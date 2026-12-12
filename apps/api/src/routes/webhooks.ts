import { Hono } from "hono";
import { prisma } from "../lib/prisma.js";
import { getEntitlements } from "../lib/entitlements.js";
import { requireAuth } from "../middleware/auth.js";
import type { AppEnv } from "../types.js";
import Stripe from "stripe";

const stripe = process.env.STRIPE_SECRET_KEY
  ? new Stripe(process.env.STRIPE_SECRET_KEY, {
      apiVersion: "2025-04-30.basil" as any,
    })
  : null;

const STRIPE_PRICE_ID = process.env.STRIPE_PRICE_ID || "price_1TG6k2BZI8X1eLjmOGHKyybA";

const app = new Hono<AppEnv>();

// POST /api/webhooks/revenuecat - Handle RevenueCat purchase events
app.post("/revenuecat", async (c) => {
  const authHeader = c.req.header("Authorization");
  const secret = process.env.REVENUECAT_WEBHOOK_SECRET;

  if (!secret && process.env.NODE_ENV === "production") {
    console.error("REVENUECAT_WEBHOOK_SECRET is not configured");
    return c.json({ error: "Webhook not configured" }, 503);
  }

  if (!secret || authHeader !== `Bearer ${secret}`) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  const payload = await c.req.json();
  const event = payload?.event ?? payload;
  if (event?.product_id !== "wohnly_pro_lifetime" ||
      !["APP_STORE", "PLAY_STORE", "MAC_APP_STORE"].includes(event.store) ||
      (process.env.NODE_ENV === "production" && event.environment !== "PRODUCTION")) {
    return c.json({ ignored: true });
  }

  const refunded = event.type === "CANCELLATION" || event.type === "REFUND";
  if (!refunded && !["NON_RENEWING_PURCHASE", "INITIAL_PURCHASE", "RESTORATION", "REFUND_REVERSED"].includes(event.type)) {
    return c.json({ ignored: true });
  }

  const userId = event.app_user_id;
  const transactionId = event.original_transaction_id || event.transaction_id;
  if (typeof userId !== "string" || !userId || typeof transactionId !== "string" || !transactionId ||
      !Number.isSafeInteger(event.event_timestamp_ms) || event.event_timestamp_ms <= 0 ||
      event.event_timestamp_ms > 8640000000000000) {
    return c.json({ error: "Missing purchase identity or timestamp" }, 400);
  }

  // Delivery can be out of order. A refund arriving first must also block a late
  // purchase retry. Only a newer refund reversal can reactivate that transaction.
  // Never transfer a transaction between accounts or grant access to deleted users.
  await prisma.$executeRaw`
    INSERT INTO "RevenueCatPurchase" ("userId", "store", "transactionId", "active", "eventAt")
    SELECT "id", ${event.store}, ${transactionId}, ${!refunded}, ${new Date(event.event_timestamp_ms)}
    FROM "User" WHERE "id" = ${userId}
    ON CONFLICT ("store", "transactionId") DO UPDATE
    SET "active" = EXCLUDED."active", "eventAt" = EXCLUDED."eventAt"
    WHERE "RevenueCatPurchase"."userId" = EXCLUDED."userId"
      AND ("RevenueCatPurchase"."eventAt" < EXCLUDED."eventAt"
        OR ("RevenueCatPurchase"."eventAt" = EXCLUDED."eventAt" AND NOT EXCLUDED."active"))
      AND ("RevenueCatPurchase"."active" OR NOT EXCLUDED."active" OR ${event.type === "REFUND_REVERSED"})
  `;

  return c.json({ ok: true });
});

// POST /api/webhooks/stripe/checkout - Create Stripe Checkout session (authenticated)
app.post("/stripe/checkout", requireAuth, async (c) => {
  const userId = c.get("userId") as string;

  // Check if already pro
  if ((await getEntitlements(userId)).pro) {
    return c.json({ error: "Already pro" }, 400);
  }

  const user = await prisma.user.findUnique({ where: { id: userId } });
  const appUrl = process.env.APP_URL || "https://wohnly.app";

  if (!stripe) return c.json({ error: "Stripe not configured" }, 503);
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    line_items: [{ price: STRIPE_PRICE_ID, quantity: 1 }],
    success_url: `${appUrl}/?purchase=success`,
    cancel_url: `${appUrl}/?purchase=cancelled`,
    customer_email: user?.email || undefined,
    client_reference_id: userId,
    metadata: { userId },
  });

  return c.json({ url: session.url });
});

// POST /api/webhooks/stripe - Handle Stripe webhook events
app.post("/stripe", async (c) => {
  const sig = c.req.header("stripe-signature");
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!webhookSecret || !stripe) return c.json({ error: "Stripe webhook not configured" }, 503);
  if (!sig) return c.json({ error: "Missing signature" }, 400);
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(await c.req.text(), sig, webhookSecret);
  } catch {
    return c.json({ error: "Invalid signature" }, 400);
  }

  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object as Stripe.Checkout.Session;
      const userId = session.client_reference_id || session.metadata?.userId;

      if (userId && session.payment_status === "paid") {
        // Store payment_intent as providerSubId so charge.refunded events can match
        const paymentIntentId = typeof session.payment_intent === "string"
          ? session.payment_intent
          : session.payment_intent?.id ?? session.id;

        await prisma.userSubscription.upsert({
          where: { userId },
          create: {
            userId,
            status: "active",
            plan: "lifetime",
            provider: "stripe",
            providerSubId: paymentIntentId,
          },
          update: {
            status: "active",
            plan: "lifetime",
            provider: "stripe",
            providerSubId: paymentIntentId,
          },
        });
      }
      break;
    }

    case "charge.refunded": {
      const charge = event.data.object as Stripe.Charge;
      // Find the subscription by provider ID
      const sub = await prisma.userSubscription.findFirst({
        where: { provider: "stripe", providerSubId: charge.payment_intent as string },
      });
      if (sub) {
        await prisma.userSubscription.update({
          where: { id: sub.id },
          data: { status: "expired" },
        });
      }
      break;
    }
  }

  return c.json({ received: true });
});

export default app;

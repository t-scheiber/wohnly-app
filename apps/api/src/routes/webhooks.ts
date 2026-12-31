import { Hono } from "hono";
import { endGuideAccess } from "../lib/guide-access.js";
import { prisma } from "../lib/prisma.js";
import { getEntitlements } from "../lib/entitlements.js";
import { requireAuth } from "../middleware/auth.js";
import type { AppEnv } from "../types.js";
import Stripe from "stripe";
import type { Prisma } from "@prisma/client";

const lifetimeProduct = "wohnly_pro_lifetime";
const stripeKey = process.env.STRIPE_SECRET_KEY;
const stripe = stripeKey
  ? new Stripe(stripeKey, {
      apiVersion: "2025-04-30.basil" as any,
    })
  : null;

const app = new Hono<AppEnv>();

/** Pro follows the payments: active while at least one of them was not refunded. */
async function syncStripeSubscription(tx: Prisma.TransactionClient, userId: string) {
  // Serialize the entitlement calculation across different payments for this user.
  await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR NO KEY UPDATE`;
  // Older accounts kept their only payment ID in UserSubscription. Preserve
  // both grants and refunds before replacing it with another payment. Never
  // overwrite a refund or owner already recorded in the per-payment table.
  await tx.$executeRaw`
    INSERT INTO "StripePurchase" ("paymentId", "userId", "active", "createdAt")
    SELECT "providerSubId", "userId", "status" = 'active', "createdAt"
    FROM "UserSubscription" s
    WHERE "userId" = ${userId} AND "provider" = 'stripe'
      AND "providerSubId" IS NOT NULL AND "status" IN ('active', 'expired')
      AND NOT EXISTS (SELECT 1 FROM "StripePurchase" p WHERE p."paymentId" = s."providerSubId")
    ON CONFLICT ("paymentId") DO NOTHING
  `;
  const paid = await tx.stripePurchase.findFirst({ where: { userId, active: true }, orderBy: { createdAt: "asc" } });
  if (paid) {
    const data = { status: "active", plan: "lifetime", provider: "stripe", providerSubId: paid.paymentId };
    await tx.userSubscription.upsert({ where: { userId }, create: { userId, ...data }, update: data });
  } else {
    await tx.userSubscription.updateMany({ where: { userId, provider: "stripe" }, data: { status: "expired" } });
  }
}

async function recordStripePayment(userId: string, paymentId: string) {
  await prisma.$transaction(async (tx) => {
    const legacyRefund = await tx.userSubscription.findFirst({
      where: { userId, provider: "stripe", providerSubId: paymentId, status: "expired" },
      select: { id: true },
    });
    // The conflict path only fills in a missing owner. A retry or late checkout
    // must never change ownership or reactivate a fully refunded payment.
    const [purchase] = await tx.$queryRaw<{ userId: string; active: boolean }[]>`
      INSERT INTO "StripePurchase" ("paymentId", "userId", "active")
      SELECT ${paymentId}, id, ${!legacyRefund} FROM "User" WHERE id = ${userId}
      ON CONFLICT ("paymentId") DO UPDATE
      SET "userId" = COALESCE("StripePurchase"."userId", EXCLUDED."userId")
      RETURNING "userId", "active"
    `;
    if (purchase?.userId === userId && purchase.active) await syncStripeSubscription(tx, userId);
  });
}

async function recordStripeRefund(paymentId: string) {
  await prisma.$transaction(async (tx) => {
    // Stripe does not guarantee delivery order. Keep the payment ID even if
    // the checkout event hasn't yet supplied its owner.
    const purchase = await tx.stripePurchase.upsert({
      where: { paymentId },
      create: { paymentId, active: false },
      update: { active: false },
    });
    if (purchase.userId) {
      await syncStripeSubscription(tx, purchase.userId);
      return;
    }
    // Bought before payments had their own table.
    await tx.userSubscription.updateMany({
      where: { provider: "stripe", providerSubId: paymentId },
      data: { status: "expired" },
    });
  });
}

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
  if (event?.product_id !== lifetimeProduct ||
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
  await endGuideAccess(userId);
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

  // Purchases from before the per-purchase table are only in UserSubscription.
  // Without this, refunding one of those left Pro switched on.
  const [own, active] = refunded
    ? await Promise.all([
        prisma.revenueCatPurchase.findFirst({ where: { userId, store: event.store, transactionId, active: false }, select: { transactionId: true } }),
        prisma.revenueCatPurchase.findFirst({ where: { userId, active: true }, select: { transactionId: true } }),
      ])
    : [null, null];
  if (own && !active) {
    await prisma.userSubscription.updateMany({
      where: { userId, provider: "revenuecat", status: "active" },
      data: { status: "expired" },
    });
  }

  return c.json({ ok: true });
});

// POST /api/webhooks/stripe/checkout - Create Stripe Checkout session (authenticated)
app.post("/stripe/checkout", requireAuth, async (c) => {
  const userId = c.get("userId") as string;

  // Check if already pro
  if ((await getEntitlements(userId)).pro) {
    return c.json({ error: "Already pro" }, 400);
  }

  const price = process.env.STRIPE_PRICE_ID?.trim();
  if (!stripe || !process.env.STRIPE_WEBHOOK_SECRET?.trim() || !price?.startsWith("price_")) {
    return c.json({ error: "Stripe Checkout not configured" }, 503);
  }
  const user = await prisma.user.findUnique({ where: { id: userId } });
  const appUrl = process.env.APP_URL || "https://wohnly.app";

  await endGuideAccess(userId);
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    line_items: [{ price, quantity: 1 }],
    success_url: `${appUrl}/?purchase=success`,
    cancel_url: `${appUrl}/?purchase=cancelled`,
    customer_email: user?.email || undefined,
    client_reference_id: userId,
    metadata: { userId, product: lifetimeProduct },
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

  // Test events must never grant or revoke access on the live account.
  if (/^(sk|rk)_live_/.test(stripeKey ?? "") && event.livemode !== true) {
    return c.json({ ignored: true });
  }

  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const session = event.data.object as Stripe.Checkout.Session;
      // Historical sessions used either owner field and had no product tag.
      // Reject conflicting owners and explicitly unrelated products.
      const owner = session.metadata?.userId;
      const product = session.metadata?.product;
      if ((product != null && product !== lifetimeProduct) ||
          (owner && session.client_reference_id && owner !== session.client_reference_id)) {
        break;
      }
      const userId = session.client_reference_id || owner;

      if (userId && session.payment_status === "paid" && session.mode === "payment") {
        // Store payment_intent as providerSubId so charge.refunded events can match
        const paymentIntentId = typeof session.payment_intent === "string"
          ? session.payment_intent
          : session.payment_intent?.id;

        if (paymentIntentId) {
          await endGuideAccess(userId);
          await recordStripePayment(userId, paymentIntentId);
        }
      }
      break;
    }

    case "charge.refunded": {
      const charge = event.data.object as Stripe.Charge;
      // Stripe sends this event for partial refunds too. Pro ends only when the
      // whole payment went back.
      const paymentId = typeof charge.payment_intent === "string" ? charge.payment_intent : charge.payment_intent?.id;
      if (charge.refunded && paymentId) await recordStripeRefund(paymentId);
      break;
    }
  }

  return c.json({ received: true });
});

export default app;

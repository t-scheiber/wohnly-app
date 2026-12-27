// Exercise the real HTTP adapter, Stripe SDK and database without contacting Stripe.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { getRequestListener } from "@hono/node-server";
import { Hono } from "hono";
import Stripe from "stripe";

test("Stripe webhook delivery over loopback HTTP", {
  skip: process.env.RUN_PURCHASE_DB_TESTS !== "1",
}, async (t) => {
  assert.match(new URL(process.env.DATABASE_URL!).pathname, /_test$/);
  const secret = "whsec_" + randomUUID();
  // Only the webhook verifier is exercised. A synthetic prefix makes the
  // handler enforce live mode without using a credential or calling Stripe.
  process.env.STRIPE_SECRET_KEY = ["sk", "live", "fixture"].join("_");
  process.env.STRIPE_WEBHOOK_SECRET = secret;
  const stripe = new Stripe("sk_test_placeholder");
  const { default: webhooks } = await import("../src/routes/webhooks.js");
  const { prisma } = await import("../src/lib/prisma.js");
  const { getEntitlements } = await import("../src/lib/entitlements.js");
  const app = new Hono().route("/api/webhooks", webhooks);
  const server = createServer(getRequestListener(app.fetch));
  const buyer = randomUUID();
  const legacy = randomUUID();
  const payment = "pi_" + randomUUID();
  const oldPayment = "pi_" + randomUUID();
  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      // Early refunds can have no owner and survive deletion of a test user.
      await prisma.stripePurchase.deleteMany({ where: { paymentId: { in: [payment, oldPayment] } } });
      await prisma.user.deleteMany({ where: { id: { in: [buyer, legacy] } } });
    } finally {
      await prisma.$disconnect();
    }
  });
  await prisma.user.createMany({ data: [buyer, legacy].map(id => ({
    id, name: "Stripe fixture", email: id + "@example.invalid",
  })) });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const url = `http://127.0.0.1:${address.port}/api/webhooks/stripe`;

  // Use non-compact JSON so parsing and reserializing before verification would fail.
  function event(type: string, object: unknown, livemode = true) {
    return JSON.stringify({ id: "evt_" + randomUUID(), object: "event", livemode, type, data: { object } }, null, 2);
  }
  const sign = (payload: string, timestamp?: number) =>
    stripe.webhooks.generateTestHeaderString({ payload, secret, timestamp });
  async function deliver(body: string, signature = sign(body), status = 200) {
    const headers = new Headers({ "content-type": "application/json" });
    if (signature) headers.set("stripe-signature", signature);
    const response = await fetch(url, { method: "POST", headers, body, redirect: "error" });
    const data = await response.json();
    assert.equal(response.status, status);
    if (status === 200) assert.deepEqual(data, { received: true });
    else assert.deepEqual(data, { error: signature ? "Invalid signature" : "Missing signature" });
  }
  const session = { mode: "payment", client_reference_id: buyer, payment_intent: payment };
  const success = event("checkout.session.async_payment_succeeded", {
    ...session, payment_status: "paid", metadata: { userId: buyer, product: "wohnly_pro_lifetime" },
  });

  await t.test("missing, mismatched and stale signatures leave no payment or entitlement", async () => {
    await deliver(success, "", 400);
    await deliver(success + "\n", sign(success), 400);
    await deliver(success, sign(success, Math.floor(Date.now() / 1000) - 3600), 400);
    assert.equal(await prisma.stripePurchase.count({ where: { paymentId: payment } }), 0);
    assert.equal(await prisma.userSubscription.count({ where: { userId: buyer } }), 0);
  });

  await t.test("test-mode charges and refunds leave no record in live mode", async () => {
    const payloads = [
      event("checkout.session.completed", { ...session, payment_status: "paid" }, false),
      event("charge.refunded", { payment_intent: payment, refunded: true }, false),
    ];
    for (const body of payloads) {
      const response = await fetch(url, {
        method: "POST", headers: { "stripe-signature": sign(body) }, body,
      });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { ignored: true });
    }
    assert.equal(await prisma.stripePurchase.count({ where: { paymentId: payment } }), 0);
    assert.equal((await getEntitlements(buyer)).pro, false);
  });

  await t.test("conflicting accounts and other products never grant access", async () => {
    for (const metadata of [{ userId: legacy }, { userId: buyer, product: "other" }]) {
      await deliver(event("checkout.session.completed", {
        ...session, payment_status: "paid", metadata,
      }));
    }
    assert.equal(await prisma.stripePurchase.count({ where: { paymentId: payment } }), 0);
    assert.equal((await getEntitlements(buyer)).pro, false);
    assert.equal((await getEntitlements(legacy)).pro, false);
  });

  await t.test("delayed success and exact replays grant once, full refund stays final", async () => {
    await deliver(event("checkout.session.completed", { ...session, payment_status: "unpaid" }));
    assert.equal((await getEntitlements(buyer)).pro, false);
    const signature = sign(success);
    await deliver(success, signature);
    await deliver(success, signature);
    assert.deepEqual(await getEntitlements(buyer), { pro: true, plan: "lifetime", provider: "stripe" });
    assert.equal(await prisma.stripePurchase.count({ where: { userId: buyer, active: true } }), 1);

    const full = event("charge.refunded", { payment_intent: { id: payment }, refunded: true });
    await deliver(full, sign(full + " "), 400);
    await deliver(event("charge.refunded", { payment_intent: payment, refunded: false }));
    assert.equal((await getEntitlements(buyer)).pro, true);
    await deliver(full);
    assert.equal((await getEntitlements(buyer)).pro, false);
    await deliver(full);
    await deliver(success, signature);
    assert.equal((await getEntitlements(buyer)).pro, false);
    assert.equal(await prisma.stripePurchase.count({ where: { userId: buyer, active: false } }), 1);
  });

  for (const status of ["active", "expired"]) {
    await t.test(`a new payment preserves an ${status} pre-migration payment through refund and replay`, async () => {
      const userId = randomUUID();
      const prior = "pi_" + randomUUID();
      const newer = "pi_" + randomUUID();
      await prisma.user.create({ data: {
        id: userId, name: "Migration fixture", email: userId + "@example.invalid",
        subscription: { create: { status, plan: "lifetime", provider: "stripe", providerSubId: prior } },
      } });
      try {
        const paid = (id: string) => deliver(event("checkout.session.completed", {
          mode: "payment", client_reference_id: userId, payment_intent: id, payment_status: "paid",
        }));
        const refund = (id: string) => deliver(event("charge.refunded", { payment_intent: id, refunded: true }));
        await paid(newer);
        assert.equal((await getEntitlements(userId)).pro, true);
        await refund(newer);
        assert.equal((await getEntitlements(userId)).pro, status === "active");
        await paid(prior);
        assert.equal((await getEntitlements(userId)).pro, status === "active");
        await Promise.all([refund(prior), refund(newer)]);
        await Promise.all([paid(prior), paid(newer)]);
        assert.equal((await getEntitlements(userId)).pro, false);
      } finally {
        await prisma.user.delete({ where: { id: userId } });
      }
    });
  }

  await t.test("a pre-migration subscription stays expired after refund and a late checkout", async () => {
    await prisma.userSubscription.create({ data: {
      userId: legacy, status: "active", plan: "lifetime", provider: "stripe", providerSubId: oldPayment,
    } });
    assert.equal((await getEntitlements(legacy)).pro, true);
    await deliver(event("charge.refunded", { payment_intent: oldPayment, refunded: true }));
    assert.equal((await getEntitlements(legacy)).pro, false);
    await deliver(event("checkout.session.completed", {
      mode: "payment", payment_status: "paid", payment_intent: oldPayment, metadata: { userId: legacy },
    }));
    assert.equal((await getEntitlements(legacy)).pro, false);
    const saved = await prisma.stripePurchase.findUniqueOrThrow({ where: { paymentId: oldPayment } });
    assert.equal(saved.userId, legacy);
    assert.equal(saved.active, false);
  });
});

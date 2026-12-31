import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { prisma } from "../src/lib/prisma.js";
import { getEntitlements } from "../src/lib/entitlements.js";
import webhooks from "../src/routes/webhooks.js";

const secret = randomUUID();
process.env.REVENUECAT_WEBHOOK_SECRET = secret;
const event = {
  type: "NON_RENEWING_PURCHASE", product_id: "wohnly_pro_lifetime",
  original_transaction_id: randomUUID(), app_user_id: randomUUID(),
  environment: "PRODUCTION", store: "APP_STORE", event_timestamp_ms: Date.now(),
};

function send(changes: Record<string, unknown>, token = secret) {
  return webhooks.request("/revenuecat", {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify({ event: { ...event, ...changes } }),
  });
}

test("unauthorized, malformed and unrelated events never grant Pro", async () => {
  assert.equal((await send({}, "wrong")).status, 401);
  assert.equal((await send({ original_transaction_id: null })).status, 400);
  assert.equal((await send({ event_timestamp_ms: "bad" })).status, 400);
  for (const change of [{ product_id: "different" }, { type: "TEST" }, { store: "TEST_STORE" }]) {
    assert.deepEqual(await (await send(change)).json(), { ignored: true });
  }
});

// Run after prisma db push on a disposable database with RUN_PURCHASE_DB_TESTS=1.
test("refunds, reversals, retries and multiple purchases", {
  skip: process.env.RUN_PURCHASE_DB_TESTS !== "1",
}, async (t) => {
  assert.match(new URL(process.env.DATABASE_URL!).pathname, /_test$/);
  const userId = event.app_user_id;
  const other = randomUUID();
  await prisma.user.createMany({ data: [userId, other].map(id => ({
    id, name: "Purchase test", email: id + "@example.invalid",
  })) });
  t.after(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [userId, other] } } });
    assert.equal(await prisma.revenueCatPurchase.count({ where: { userId } }), 0);
    await prisma.$disconnect();
  });

  async function deliver(type: string, offset: number, extra: Record<string, unknown> = {}) {
    const response = await send({ type, event_timestamp_ms: event.event_timestamp_ms + offset, ...extra });
    assert.equal(response.status, 200);
  }
  const pro = async () => (await getEntitlements(userId)).pro;
  await prisma.user.update({ where: { id: userId }, data: { guideWebOnly: true } });
  await deliver(event.type, 0);
  assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: userId } })).guideWebOnly, false);
  assert.equal(await pro(), true);
  await deliver("CANCELLATION", 1, { app_user_id: other });
  assert.equal(await pro(), true);
  await deliver("CANCELLATION", 2);
  assert.equal(await pro(), false);
  await Promise.all([deliver(event.type, 0), deliver("CANCELLATION", 2), deliver("RESTORATION", 3)]);
  assert.equal(await pro(), false);
  await deliver("REFUND_REVERSED", 4);
  await deliver("CANCELLATION", 2);
  assert.equal(await pro(), true);
  const android = { store: "PLAY_STORE", original_transaction_id: randomUUID() };
  await deliver(event.type, 5, android);
  await deliver("REFUND", 6);
  assert.equal(await pro(), true);
  await deliver("CANCELLATION", 7, android);
  assert.equal(await pro(), false);
  const delayed = { original_transaction_id: randomUUID() };
  await deliver("CANCELLATION", 9, delayed);
  await deliver(event.type, 8, delayed);
  assert.equal(await pro(), false);
  await prisma.userSubscription.create({ data: { userId, status: "active", plan: "lifetime", provider: "stripe" } });
  await deliver(event.type, 10, { original_transaction_id: "stripe-test-" + userId });
  await deliver("CANCELLATION", 11, { original_transaction_id: "stripe-test-" + userId });
  assert.deepEqual(await getEntitlements(userId), { pro: true, plan: "lifetime", provider: "stripe" });
});

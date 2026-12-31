import { test } from "node:test";
import assert from "node:assert/strict";
import Stripe from "stripe";
import { Hono } from "hono";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { randomUUID } from "node:crypto";

test("guide verification reads signed, fresh, explicitly free sessions only", {
  skip: process.env.RUN_PURCHASE_DB_TESTS !== "1", timeout: 15000,
}, async t => {
  const dbUrl = new URL(process.env.DATABASE_URL!);
  assert.ok(["localhost", "127.0.0.1"].includes(dbUrl.hostname));
  assert.match(dbUrl.pathname, /_test$/);
  const { prisma } = await import("../src/lib/prisma.js");
  const { auth } = await import("../src/auth.js");
  const router = (await import("../src/routes/guide-access.js")).default;
  const { eventListener } = await import("../src/lib/events/listener.js");
  process.env.STRIPE_SECRET_KEY = "sk_test_fixture";
  process.env.STRIPE_PRICE_ID = "price_fixture";
  process.env.STRIPE_WEBHOOK_SECRET = randomUUID();
  const stripe = new Stripe("sk_test_fixture");
  const webhooks = (await import("../src/routes/webhooks.js")).default;
  await eventListener.start();
  t.after(() => eventListener.stop());
  const app = new Hono().route("/api/guide-access", router);
  const db: Record<string, any[]> = { user: [], session: [], account: [], verification: [] };
  const fixture = betterAuth({
    ...auth.options, database: memoryAdapter(db),
    databaseHooks: undefined, plugins: [], socialProviders: {}, emailAndPassword: { enabled: true },
  });
  const userId = randomUUID();
  const email = userId + "@example.test";
  const password = randomUUID();
  const signup = await fixture.api.signUpEmail({
    body: { email, password, name: "Guide fixture" }, asResponse: true,
  });
  const cookie = signup.headers.getSetCookie().find(c => c.includes("session_token="))!.split(";")[0];
  const headers = { origin: "https://wohnly.app", "sec-fetch-site": "same-site", cookie };
  const watch = async (sessionCookie: string) => {
    const response = await app.request("/api/guide-access", {
      headers: { ...headers, cookie: sessionCookie, accept: "text/event-stream" },
    });
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    const reader = response.body!.getReader();
    const read = async () => new TextDecoder().decode((await reader.read()).value);
    const handle = (await read()).match(/^data: true\nid: ([a-f0-9-]{36})\n\n$/)?.[1];
    assert.ok(handle);
    return { handle, read };
  };
  let handle = "";
  async function check(eligible: boolean, overrides: Record<string,string> = {}) {
    const res = await app.request("/api/guide-access", { headers: { ...headers, "x-guide-stream": handle, ...overrides } });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "private, no-store");
    assert.equal(res.headers.has("set-cookie"), false);
    assert.deepEqual(await res.json(), { eligible });
  }
  await prisma.user.create({ data: { id: userId, email, emailVerified: true, name: "Guide fixture" } });
  t.after(async () => {
    await prisma.household.deleteMany({ where: { createdBy: userId } });
    await prisma.user.deleteMany({ where: { id: userId } });
    await prisma.$disconnect();
  });
  const token = db.session[0].token;
  const future = new Date(Date.now() + 60000);
  const past = new Date(Date.now() - 60000);
  const session = await prisma.session.create({ data: { token, userId, expiresAt: future } });
  await check(false);
  await prisma.user.update({ where: { id: userId }, data: { guideWebOnly: true } });
  await check(false);
  const { publishEvent } = await import("../src/lib/events/publisher.js");
  const remote = await Promise.all(Array.from({ length: 8 }, () => watch(cookie)));
  const extra = await app.request("/api/guide-access", {
    headers: { ...headers, accept: "text/event-stream" },
  });
  assert.equal(await extra.text(), "data: false\n\n");
  await prisma.$transaction(tx => publishEvent(tx, { type: "guide.closed", userId }));
  for (const stream of remote) assert.equal(await stream.read(), "data: false\n\n");
  const first = await watch(cookie);
  handle = first.handle;
  await check(true);
  await check(true, { origin: "https://www.wohnly.app" });
  const invalidHeaders: Record<string, string>[] = [
    { cookie: "" }, { cookie: cookie + "x" }, { cookie: cookie + "; " + cookie },
    { origin: "https://other.invalid" }, { "sec-fetch-site": "cross-site" },
    { authorization: "Bearer ignored" }, { "x-session-token": "ignored" },
  ];
  for (const invalid of invalidHeaders) await check(false, invalid);
  assert.deepEqual(await prisma.session.findUnique({ where: { token } }), session);
  await prisma.userSubscription.create({ data: { userId } });
  for (const data of [
    { status: "active" }, { status: "expired" }, { status: "cancelled" },
    { status: "free", expiresAt: past }, { expiresAt: null },
    { expiresAt: future, updatedAt: past }, { updatedAt: future },
  ]) {
    await prisma.userSubscription.update({ where: { userId }, data });
    await check(false);
  }
  await prisma.userSubscription.delete({ where: { userId } });
  await check(true);
  await prisma.stripePurchase.create({ data: { userId, paymentId: userId } });
  await check(false);
  await prisma.stripePurchase.delete({ where: { paymentId: userId } });
  await prisma.revenueCatPurchase.create({ data: {
    userId, store: "test", transactionId: userId, active: true, eventAt: new Date(),
  } });
  await check(false);
  await prisma.revenueCatPurchase.deleteMany({ where: { userId } });
  await prisma.windowsPurchase.create({ data: { userId, itemId: userId, verifiedAt: past, validUntil: past } });
  await check(false);
  await prisma.windowsPurchase.delete({ where: { itemId: userId } });
  await check(true);
  const login = await fixture.api.signInEmail({ body: { email, password }, asResponse: true });
  const secondCookie = login.headers.getSetCookie().find(c => c.includes("session_token="))!.split(";")[0];
  assert.notEqual(secondCookie, cookie);
  await prisma.session.create({ data: { token: db.session[1].token, userId, expiresAt: future } });
  const second = await watch(secondCookie);
  assert.notEqual(second.handle, handle);
  await check(false, { cookie: secondCookie });
  await check(true, { cookie: secondCookie, "x-guide-stream": second.handle });
  const epochRoutes = (await import("../src/routes/epochs.js")).default;
  const household = await prisma.household.create({
    data: { createdBy: userId, name: "test", members: { create: { userId, role: "OWNER" } } },
  });
  const device = () => prisma.device.create({ data: { userId, publicKey: randomUUID(), status: "approved" } });
  const removed = await device();
  const retained = await device();
  await prisma.householdKeyEnvelope.createMany({
    data: [removed, retained].map(d => ({ deviceId: d.id, householdId: household.id, sealedHK: "fixture" })),
  });
  const removal = await epochRoutes.request(`/${household.id}/devices/${removed.id}`, { method: "DELETE", headers });
  assert.equal(removal.status, 200);
  assert.equal(await first.read(), "data: false\n\n");
  assert.equal(await second.read(), "data: false\n\n");
  await check(false);
  await prisma.session.create({ data: { token: db.session[1].token, userId, expiresAt: future } });
  const tabA = await watch(cookie);
  const tabB = await watch(secondCookie);
  handle = tabA.handle;
  const create = t.mock.method(Object.getPrototypeOf(stripe.checkout.sessions), "create", async () => {
    const current = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    assert.equal(current.guideWebOnly, false);
    return { url: "https://checkout.invalid" };
  });
  const checkout = await webhooks.request("/stripe/checkout", { method: "POST", headers });
  assert.equal(checkout.status, 200);
  assert.equal(create.mock.callCount(), 1);
  assert.equal(await tabA.read(), "data: false\n\n");
  assert.equal(await tabB.read(), "data: false\n\n");
  await check(false);
  await prisma.user.update({ where: { id: userId }, data: { guideWebOnly: true } });
  await check(false);
  const third = await watch(cookie);
  handle = third.handle;
  await check(true);
  eventListener.emit("disconnect");
  assert.equal(await third.read(), "data: false\n\n");
  await check(false);
  await prisma.session.update({ where: { token }, data: { expiresAt: past } });
  await check(false);
  assert.ok(await prisma.session.findUnique({ where: { token } }));
  await prisma.session.delete({ where: { token } });
  await check(false);
  const original = prisma.session.findFirst;
  // Revoke between the initial read and the post-registration check.
  const { endGuideAccess } = await import("../src/lib/guide-access.js");
  let reads = 0;
  try {
    prisma.session.findFirst = ((args: Parameters<typeof original>[0]) => {
      if (++reads === 2) return endGuideAccess(userId).then(() => original(args));
      return original(args);
    }) as typeof original;
    const racing = await app.request("/api/guide-access", {
      headers: { ...headers, cookie: secondCookie, accept: "text/event-stream" },
    });
    assert.equal(await racing.text(), "data: false\n\n");
    assert.equal(reads, 2);
  } finally {
    prisma.session.findFirst = original;
  }
  await prisma.user.update({ where: { id: userId }, data: { guideWebOnly: true } });
  const last = await watch(secondCookie);
  const users = (await import("../src/routes/user.js")).default;
  assert.equal((await users.request("/account", {
    method: "DELETE", headers: { ...headers, cookie: secondCookie },
  })).status, 200);
  assert.equal(await last.read(), "data: false\n\n");
  const down = t.mock.fn(() => { throw new Error("offline"); });
  try {
    prisma.session.findFirst = down;
    await check(false);
    assert.equal(down.mock.callCount(), 1);
  } finally {
    prisma.session.findFirst = original;
  }
});

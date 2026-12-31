/**
 * Household access, expense edits and Stripe payments against a real,
 * throwaway PostgreSQL database. Uses its own random ids and removes them.
 *
 * Runs after prisma db push on a database ending in "_test" with
 * RUN_PURCHASE_DB_TESTS=1.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test, before, after, mock } from "node:test";
import Stripe from "stripe";

const enabled = process.env.RUN_PURCHASE_DB_TESTS === "1";
const options = { skip: enabled ? false : "set RUN_PURCHASE_DB_TESTS=1 with a throwaway *_test database" };
const run = randomUUID().slice(0, 8);
const id = (name: string) => `${name}-${run}`;
const STRIPE_WEBHOOK_SECRET = `whsec_${run}`;

let currentUser = "";
let currentToken: string | undefined;
let mods: any;

before(async () => {
  if (!enabled) return;
  assert.match(new URL(process.env.DATABASE_URL!).pathname, /_test$/);
  process.env.STRIPE_SECRET_KEY = "sk_test_placeholder";
  process.env.STRIPE_WEBHOOK_SECRET = STRIPE_WEBHOOK_SECRET;
  const [{ auth }, { prisma }, epochs, envelopes, access, households, expenses, members, webhooks, { getEntitlements }] = await Promise.all([
    import("../src/auth.js"), import("../src/lib/prisma.js"), import("../src/routes/epochs.js"), import("../src/routes/envelopes.js"),
    import("../src/routes/access.js"), import("../src/routes/households.js"), import("../src/routes/expenses.js"), import("../src/routes/members.js"),
    import("../src/routes/webhooks.js"), import("../src/lib/entitlements.js"),
  ]);
  mock.method(auth.api, "getSession", async () => ({
    response: { session: { token: currentToken }, user: { id: currentUser, email: `${currentUser}@test.invalid`, name: `Name ${currentUser}` } },
    headers: new Headers(),
  }));
  mods = { prisma, epochs: epochs.default, envelopes: envelopes.default, access: access.default, households: households.default, expenses: expenses.default, members: members.default, webhooks: webhooks.default, getEntitlements };
  await prisma.user.createMany({ data: ["ann", "ben", "cat", "dan", "eve", "fay"].map((n) => ({ id: id(n), name: `Name ${id(n)}`, email: `${id(n)}@test.invalid` })) });
});

after(async () => {
  if (enabled) {
    await mods.prisma.household.deleteMany({ where: { createdBy: { endsWith: run } } });
    await mods.prisma.user.deleteMany({ where: { id: { endsWith: run } } });
    await mods.prisma.$disconnect();
  }
  mock.restoreAll();
});

const as = (name: string, token?: string) => { currentUser = id(name); currentToken = token; };
const send = (app: any, path: string, body?: unknown, method = "POST") =>
  app.request(path, body === undefined ? { method } : { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const device = (name: string, publicKey = `pk-${name}-${run}`) => ({ publicKey, fingerprint: name, deviceName: name, sealedHK: "sealed" });

let household: { id: string; inviteCode: string };
let annDevice: string;
const annPrint = randomUUID();
const benPrint = randomUUID();
let benDevice: string;

async function join(name: string, fingerprint: string, publicKey = `pk-${name}-${run}`) {
  as(name);
  return send(mods.households, "/join", { code: household.inviteCode, requesterDevicePublicKey: publicKey, requesterDeviceFingerprint: fingerprint, requesterDeviceName: `${name}'s phone` });
}

test("a person approved by code gets their account name, and one person can't be in two households", options, async () => {
  const { prisma, households, access } = mods;
  as("ann");
  const created = await (await send(households, "/", { name: "Flat", ...device("ann"), fingerprint: annPrint })).json();
  household = created.household;
  annDevice = created.deviceId;
  assert.equal((await send(households, "/", { name: "Second", ...device("ann"), fingerprint: annPrint })).status, 409);

  const request = await (await join("ben", benPrint)).json();
  as("ann");
  const approved = await send(access, `/requests/${request.requestId ?? request.id}/approve`, { verificationCode: request.verificationCode, sealedHK: "sealed-for-ben" });
  assert.equal(approved.status, 200, await approved.clone().text());
  const ben = await prisma.householdMember.findFirstOrThrow({ where: { userId: id("ben") } });
  assert.equal(ben.displayName, `Name ${id("ben")}`);
  assert.equal(ben.email, `${id("ben")}@test.invalid`);
  benDevice = (await prisma.device.findFirstOrThrow({ where: { userId: id("ben") } })).id;

  // Cat asks to join, then creates an own household instead: the open request is gone.
  const waiting = await (await join("cat", randomUUID())).json();
  assert.equal((await send(households, "/", { name: "Cat's", ...device("cat"), fingerprint: randomUUID() })).status, 201);
  assert.equal((await prisma.accessRequest.findUniqueOrThrow({ where: { id: waiting.requestId ?? waiting.id } })).status, "EXPIRED");
  assert.equal((await join("cat", randomUUID())).status, 409);
});

test("a removed device gets no key until it is approved again, and its owner is signed out", options, async () => {
  const { prisma, epochs, envelopes, access } = mods;
  const sessions = async () => (await prisma.session.findMany({ where: { userId: { endsWith: run } }, orderBy: { token: "asc" } })).map((s: any) => s.token);
  await prisma.session.createMany({ data: ["ann-1", "ben-1", "ben-2"].map((t) => ({ id: id(t), token: id(t), userId: id(t.slice(0, 3)), expiresAt: new Date(Date.now() + 1e7) })) });

  as("ann", id("ann-1"));
  assert.equal((await send(epochs, `/${household.id}/devices/${benDevice}`, undefined, "DELETE")).status, 200);
  assert.deepEqual(await sessions(), [id("ann-1")]);

  const listed = await (await send(envelopes, `/${household.id}/devices`, undefined, "GET")).json();
  const state = await (await send(envelopes, `/${household.id}/key-state`, undefined, "GET")).json();
  assert.ok(!JSON.stringify([listed.devices, state]).includes(benDevice));
  as("ben");
  // Its owner is told, so the app on it drops the stored key.
  assert.deepEqual((await (await send(envelopes, `/${household.id}/key-state`, undefined, "GET")).json()).revokedDeviceIds, [benDevice]);
  as("ann", id("ann-1"));
  // What an older app does on its own: seal the key to every member device.
  const { keyEpoch } = await prisma.household.findUniqueOrThrow({ where: { id: household.id } });
  assert.equal((await send(envelopes, `/${household.id}/envelopes`, { deviceId: benDevice, keyEpoch, sealedHK: "again" })).status, 403);
  assert.equal(await prisma.householdKeyEnvelope.count({ where: { deviceId: benDevice } }), 0);

  // The last device that can open the household stays.
  const last = await send(epochs, `/${household.id}/devices/${annDevice}`, undefined, "DELETE");
  assert.equal(last.status, 409);
  assert.equal((await last.json()).code, "last_device");

  as("ben");
  const request = await (await send(access, "/requests", { kind: "DEVICE_ENROLLMENT", householdId: household.id, requesterDevicePublicKey: `pk-ben-${run}`, requesterDeviceFingerprint: benPrint })).json();
  // Ben has no other device, so the owner sees the request and approves it. Ann's own personal key is not passed on.
  await prisma.user.update({ where: { id: id("ben") }, data: { personalKeyInitializedAt: new Date() } });
  as("dan");
  assert.equal((await send(access, `/requests/${request.id}/approve`, { verificationCode: request.verificationCode, sealedHK: "x" })).status, 403);
  as("ann", id("ann-1"));
  const incoming = await (await send(access, "/requests?scope=incoming", undefined, "GET")).json();
  assert.ok(incoming.requests.some((r: any) => r.id === request.id));
  const approved = await send(access, `/requests/${request.id}/approve`, { verificationCode: request.verificationCode, sealedHK: "sealed-again", sealedPersonalKey: "ann's" });
  assert.equal(approved.status, 200, await approved.clone().text());
  assert.equal(await prisma.revokedHouseholdDevice.count({ where: { deviceId: benDevice } }), 0);
  assert.equal(await prisma.householdKeyEnvelope.count({ where: { deviceId: benDevice } }), 1);
  assert.equal(await prisma.personalKeyEnvelope.count({ where: { deviceId: benDevice } }), 0);
  // No device of Ben's had his personal key, so he can start a new one.
  const ben = await prisma.user.findUniqueOrThrow({ where: { id: id("ben") } });
  assert.deepEqual([ben.personalKeyEpoch, ben.personalKeyInitializedAt], [2, null]);
});

test("a device gets the older key versions too, but only from someone who holds them and only once approved", options, async () => {
  const { prisma, households, epochs, envelopes, access } = mods;
  const json = async (res: Response) => { assert.ok(res.ok, `${res.status} ${await res.clone().text()}`); return res.json(); };
  const keyState = async (name: string) => { as(name); return json(await send(envelopes, `/${home}/key-state`, undefined, "GET")); };
  const versions = async (deviceId: string) => (await prisma.householdKeyEnvelope.findMany({ where: { householdId: home, deviceId }, orderBy: { keyEpoch: "asc" } })).map((e: any) => [e.keyEpoch, e.sealedHK]);

  as("fay");
  const created = await json(await send(households, "/", { name: "Fay's", ...device("fay"), fingerprint: randomUUID() }));
  const home = created.household.id;
  const fayDevice = created.deviceId;
  assert.deepEqual((await keyState("fay")).missingOlderKeys, []);
  await json(await send(epochs, `/${home}/epochs/commit`, { fromEpoch: 1, toEpoch: 2, envelopes: [{ deviceId: fayDevice, sealedHK: "fay-2" }] }));

  // Fay approves a second phone. The old key must not be stored as version 2.
  const enroll = async () => {
    as("fay");
    return json(await send(access, "/requests", { kind: "DEVICE_ENROLLMENT", householdId: home, requesterDevicePublicKey: `pk-${randomUUID()}`, requesterDeviceFingerprint: randomUUID() }));
  };
  const second = await enroll();
  const approve = (request: any, body: object) => send(access, `/requests/${request.id}/approve`, { verificationCode: request.verificationCode, ...body });
  const stale = await approve(second, { sealedHK: "old-key", keyEpoch: 1 });
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).code, "key_changed");
  const phone = (await json(await approve(second, { sealedHK: "phone-2", keyEpoch: 2, olderKeys: [{ epoch: 1, sealedHK: "phone-1" }, { epoch: 2, sealedHK: "wrong" }, { epoch: 7, sealedHK: "future" }] }))).deviceId;
  assert.deepEqual(await versions(phone), [[1, "phone-1"], [2, "phone-2"]]);
  assert.deepEqual((await keyState("fay")).missingOlderKeys, []);

  // An app up to 1.7.0 sends only the current key. The gap is listed and can be filled.
  const third = (await json(await approve(await enroll(), { sealedHK: "tablet-2" }))).deviceId;
  assert.deepEqual(await versions(third), [[2, "tablet-2"]]);
  const state = await keyState("fay");
  assert.deepEqual(state.missingOlderKeys, [{ deviceId: third, epoch: 1 }]);
  assert.deepEqual(state.missingAtEpoch, []);
  await json(await send(envelopes, `/${home}/envelopes`, { deviceId: third, keyEpoch: 1, sealedHK: "tablet-1" }));
  assert.deepEqual((await keyState("fay")).missingOlderKeys, []);

  // A device nobody has given the current key yet isn't offered older ones.
  const waiting = await prisma.device.create({ data: { userId: id("fay"), publicKey: `pk-waiting-${run}`, status: "approved" } });
  assert.deepEqual((await keyState("fay")).missingOlderKeys, []);
  await prisma.device.delete({ where: { id: waiting.id } });

  // An approver can't pass on a version they never held.
  await prisma.householdKeyEnvelope.deleteMany({ where: { householdId: home, keyEpoch: 1 } });
  const fourth = (await json(await approve(await enroll(), { sealedHK: "x-2", keyEpoch: 2, olderKeys: [{ epoch: 1, sealedHK: "made-up" }] }))).deviceId;
  assert.deepEqual(await versions(fourth), [[2, "x-2"]]);

  // Someone outside the household learns nothing.
  as("eve");
  assert.equal((await send(envelopes, `/${home}/key-state`, undefined, "GET")).status, 403);
});

test("a cancelled request can't be approved", options, async () => {
  const { access } = mods;
  const request = await (await join("dan", randomUUID())).json();
  const requestId = request.requestId ?? request.id;
  as("ben");
  assert.equal((await (await send(access, `/requests/${requestId}/cancel`, {})).json()).cancelled, false);
  as("dan");
  assert.equal((await (await send(access, `/requests/${requestId}/cancel`, {})).json()).cancelled, true);
  as("ann");
  assert.notEqual((await send(access, `/requests/${requestId}/approve`, { verificationCode: request.verificationCode, sealedHK: "x" })).status, 200);
});

test("editing an old equal expense keeps the people it was shared with", options, async () => {
  const { prisma, expenses, members } = mods;
  as("ann");
  const amounts = (rows: any[]) => rows.map((s) => Number(s.amount).toFixed(2)).sort();
  const { expense } = await (await send(expenses, "/", { title: "Pizza", amount: 30, category: "Food" })).json();
  const dan = await prisma.householdMember.create({ data: { userId: id("dan"), householdId: household.id } });
  const saved = async () => prisma.expenseSplit.findMany({ where: { expenseId: expense.id } });
  assert.equal((await send(expenses, `/${expense.id}`, { title: "Pizza night", amount: 30, splitType: "equal" }, "PATCH")).status, 200);
  assert.deepEqual(amounts(await saved()), ["15.00", "15.00"]);
  assert.equal((await send(expenses, `/${expense.id}`, { amount: 40, splitType: "equal" }, "PATCH")).status, 200);
  assert.deepEqual(amounts(await saved()), ["20.00", "20.00"]);
  assert.ok(!(await saved()).some((s: any) => s.memberId === dan.id));

  const balances = await (await send(members, "/balances", undefined, "GET")).json();
  assert.ok(balances.members.every((m: any) => Number.isFinite(m.net ?? m.balance ?? 0)));
});

const stripe = new Stripe("sk_test_placeholder");
async function deliver(type: string, object: unknown) {
  const payload = JSON.stringify({ id: `evt_${randomUUID()}`, object: "event", type, data: { object } });
  const res = await mods.webhooks.request("/stripe", {
    method: "POST", body: payload,
    headers: { "stripe-signature": stripe.webhooks.generateTestHeaderString({ payload, secret: STRIPE_WEBHOOK_SECRET }) },
  });
  assert.equal(res.status, 200, await res.clone().text());
}
const paid = (payment: string) => deliver("checkout.session.completed", {
  mode: "payment", payment_status: "paid", payment_intent: payment, metadata: { userId: id("eve") },
});
const refund = (payment: string, refunded: boolean) => deliver("charge.refunded", { payment_intent: payment, refunded });
const pro = async () => (await mods.getEntitlements(id("eve"))).pro;

test("missing Stripe price or signing secret blocks checkout before contacting Stripe", options, async () => {
  as("eve");
  delete process.env.STRIPE_PRICE_ID;
  assert.equal((await send(mods.webhooks, "/stripe/checkout", {})).status, 503);
  process.env.STRIPE_PRICE_ID = "price_fixture";
  delete process.env.STRIPE_WEBHOOK_SECRET;
  try {
    assert.equal((await send(mods.webhooks, "/stripe/checkout", {})).status, 503);
  } finally {
    process.env.STRIPE_WEBHOOK_SECRET = STRIPE_WEBHOOK_SECRET;
    delete process.env.STRIPE_PRICE_ID;
  }
});

test("Pro survives a partial Stripe refund and a refund of one of two payments", options, async () => {
  await paid(id("pi_1"));
  assert.equal(await pro(), true);
  await refund(id("pi_1"), false);
  assert.equal(await pro(), true);
  await paid(id("pi_2"));
  await refund(id("pi_1"), true);
  assert.equal(await pro(), true);
  await paid(id("pi_1")); // Stripe repeats an old event
  await refund(id("pi_2"), true);
  assert.equal(await pro(), false);
});

test("a delayed payment grants Pro only after successful payment, once", options, async () => {
  const payment = id("pi_async");
  const session = { mode: "payment", payment_intent: { id: payment }, client_reference_id: id("eve") };
  await deliver("checkout.session.completed", { ...session, payment_status: "unpaid" });
  await deliver("checkout.session.async_payment_failed", { ...session, payment_status: "unpaid" });
  assert.equal(await pro(), false);
  const success = () => deliver("checkout.session.async_payment_succeeded", { ...session, payment_status: "paid" });
  await Promise.all([success(), success()]);
  assert.equal(await pro(), true);
  assert.equal(await mods.prisma.stripePurchase.count({ where: { paymentId: payment } }), 1);
  await refund(payment, true);
  await success();
  assert.equal(await pro(), false);
});

test("a full refund delivered before or alongside checkout remains final", options, async () => {
  const payment = id("pi_early");
  await refund(payment, true);
  await refund(payment, true);
  assert.equal(await pro(), false);
  await paid(payment);
  assert.equal(await pro(), false);
  const stored = await mods.prisma.stripePurchase.findUniqueOrThrow({ where: { paymentId: payment } });
  assert.equal(stored.userId, id("eve"));
  assert.equal(stored.active, false);
  const concurrent = id("pi_concurrent");
  await Promise.all([paid(concurrent), refund(concurrent, true)]);
  assert.equal(await pro(), false);
});

test("a partial refund before checkout does not block Pro", options, async () => {
  const payment = id("pi_partial_early");
  await refund(payment, false);
  await paid(payment);
  assert.equal(await pro(), true);
  await refund(payment, true);
  assert.equal(await pro(), false);
});

test("account deletion removes personal data and a sole-member household but keeps shared expenses", options, async () => {
  const users = (await import("../src/routes/user.js")).default;
  const { prisma } = mods;
  const owner = id("departing");
  const shared = id("shared-home");
  const solo = id("solo-home");
  await prisma.user.create({ data: { id: owner, email: `${owner}@test.invalid`, name: "Owner" } });
  for (const householdId of [solo, shared]) {
    const members = [{ userId: owner, role: "OWNER" }];
    if (householdId === shared) members.push({ userId: id("ben"), role: "MEMBER" });
    await prisma.household.create({
      data: { id: householdId, name: householdId, createdBy: owner, members: { create: members } },
    });
    await prisma.expense.create({ data: { householdId, title: "Groceries", amount: 25, paidById: owner } });
    await prisma.shoppingItem.create({ data: { householdId, name: "Milk", addedBy: owner, isPersonal: true } });
  }

  as("departing");
  const response = await send(users, "/account", undefined, "DELETE");
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { success: true, message: "Your account has been deleted." });
  assert.equal(await prisma.user.count({ where: { id: owner } }), 0);
  assert.equal(await prisma.shoppingItem.count({ where: { addedBy: owner } }), 0);
  assert.equal(await prisma.household.count({ where: { id: solo } }), 0);
  assert.equal(await prisma.expense.count({ where: { householdId: solo } }), 0);
  assert.equal(await prisma.householdMember.count({ where: { householdId: shared, userId: id("ben"), role: "OWNER" } }), 1);
  assert.equal(await prisma.expense.count({ where: { householdId: shared } }), 1);
});

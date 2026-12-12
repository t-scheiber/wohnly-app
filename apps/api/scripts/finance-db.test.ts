/**
 * Finance checks against a real, throwaway PostgreSQL database.
 *
 * Skipped unless FINANCE_DB_TEST_URL is set, equals DATABASE_URL and names a
 * database ending in "_test". The test deletes every row in that database.
 *
 *   createdb wohnly_finance_test
 *   DATABASE_URL=postgresql://.../wohnly_finance_test npx prisma db push   (from apps/api)
 *   FINANCE_DB_TEST_URL=$DATABASE_URL npx tsx --test apps/api/scripts/finance-db.test.ts
 */
import assert from "node:assert/strict";
import { test, before, after, mock } from "node:test";

const url = process.env.FINANCE_DB_TEST_URL;
const enabled = !!url && url === process.env.DATABASE_URL && /_test$/.test(new URL(url).pathname);
const options = { skip: enabled ? false : "set FINANCE_DB_TEST_URL to a throwaway *_test database" };

let currentUser = "u1";
let mods: any;

before(async () => {
  if (!enabled) return;
  const [{ auth }, { prisma }, expenses, finance, subscriptions, departure, splits] = await Promise.all([
    import("../src/auth.js"), import("../src/lib/prisma.js"), import("../src/routes/expenses.js"),
    import("../src/routes/finance.js"), import("../src/routes/subscriptions.js"), import("../src/lib/member-departure.js"),
    import("../src/lib/finance-splits.js"),
  ]);
  mock.method(auth.api, "getSession", async () => ({ response: { user: { id: currentUser, email: `${currentUser}@test.invalid`, name: currentUser } }, headers: new Headers() }));
  mods = { prisma, expenses: expenses.default, finance: finance.default, subscriptions: subscriptions.default, cleanMemberDeparture: departure.cleanMemberDeparture, addMemberToFinanceSplits: splits.addMemberToFinanceSplits };
  const { prisma: db } = mods;
  await db.$executeRawUnsafe(`TRUNCATE "User", "Household" CASCADE`);
  for (const id of ["u1", "u2", "u3", "u4", "u9"]) await db.user.create({ data: { id, name: id.toUpperCase(), email: `${id}@test.invalid` } });
  await db.household.create({ data: { id: "h1", name: "Flat", createdBy: "u1" } });
  await db.household.create({ data: { id: "h2", name: "Other", createdBy: "u9" } });
  await db.householdMember.createMany({ data: [
    { id: "m1", userId: "u1", householdId: "h1", role: "OWNER" },
    { id: "m2", userId: "u2", householdId: "h1" },
    { id: "m3", userId: "u3", householdId: "h1" },
    { id: "m9", userId: "u9", householdId: "h2", role: "OWNER" },
  ] });
});

after(async () => {
  if (enabled) await mods.prisma.$disconnect();
  mock.restoreAll();
});

const send = (app: any, path: string, body?: unknown, method = "POST") =>
  app.request(path, body === undefined ? { method } : { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const as = (userId: string) => { currentUser = userId; };
const money = (rows: { memberId: string; amount: unknown }[]) =>
  Object.fromEntries([...rows].sort((a, b) => a.memberId.localeCompare(b.memberId)).map((r) => [r.memberId, Number(r.amount).toFixed(2)]));

test("recurring bills keep their saved split through a rent change, a move-out and a move-in", options, async () => {
  const { prisma, subscriptions } = mods;
  as("u1");
  const rent = await (await send(subscriptions, "/", { name: "Rent", amount: 1200, frequency: "monthly", category: "Housing", splitType: "percentage", splits: [{ memberId: "m1", percentage: 60 }, { memberId: "m2", percentage: 30 }, { memberId: "m3", percentage: 10 }] })).json();
  assert.deepEqual(money(rent.subscription.splits), { m1: "720.00", m2: "360.00", m3: "120.00" });
  const raised = await (await send(subscriptions, `/${rent.subscription.id}`, { amount: 1250 }, "PATCH")).json();
  assert.deepEqual(money(raised.subscription.splits), { m1: "750.00", m2: "375.00", m3: "125.00" });
  const net = await (await send(subscriptions, "/", { name: "Internet", amount: 30, frequency: "monthly", category: "Utilities" })).json();
  assert.equal(net.subscription.includeNewMembers, true);
  const gym = await (await send(subscriptions, "/", { name: "Gym", amount: 40, frequency: "monthly", category: "Health", splitType: "fixed", splits: [{ memberId: "m3", amount: 40 }] })).json();
  assert.equal((await send(subscriptions, `/${gym.subscription.id}`, { amount: 45 }, "PATCH")).status, 400);

  // m3 moves out the way the leave flow does it
  await prisma.$transaction(async (tx: any) => {
    await mods.cleanMemberDeparture(tx, "h1", "u3");
    await tx.householdMember.delete({ where: { id: "m3" } });
  });
  const after = await prisma.subscription.findMany({ where: { householdId: "h1" }, include: { splits: true }, orderBy: { name: "asc" } });
  const byName = Object.fromEntries(after.map((s: any) => [s.name, s]));
  assert.deepEqual(money(byName.Rent.splits), { m1: "833.38", m2: "416.62" });
  assert.deepEqual(byName.Rent.splits.map((s: any) => Number(s.percentage)).sort(), [33.33, 66.67]);
  assert.deepEqual(money(byName.Internet.splits), { m1: "15.00", m2: "15.00" });
  assert.deepEqual(money(byName.Gym.splits), { m1: "20.00", m2: "20.00" });
  assert.equal(byName.Gym.splitType, "equal");

  // u4 moves in: only the "include new people" bill changes
  await prisma.$transaction(async (tx: any) => {
    const m4 = await tx.householdMember.create({ data: { id: "m4", userId: "u4", householdId: "h1" } });
    await mods.addMemberToFinanceSplits(tx, "h1", m4.id);
  });
  const net2 = await prisma.subscription.findUnique({ where: { id: net.subscription.id }, include: { splits: true } });
  assert.deepEqual(money(net2.splits), { m1: "10.00", m2: "10.00", m4: "10.00" });
  const rent2 = await prisma.subscription.findUnique({ where: { id: rent.subscription.id }, include: { splits: true } });
  assert.deepEqual(money(rent2.splits), { m1: "833.38", m2: "416.62" });
});

test("refunds: no overcredit under concurrency, no double posting on retry, no cross-household access", options, async () => {
  const { prisma, expenses, finance } = mods;
  as("u1");
  const created = await (await send(expenses, "/", { title: "Groceries", amount: 100, category: "groceries", splitType: "custom", splits: [{ memberId: "m1", amount: 60 }, { memberId: "m2", amount: 40 }] })).json();
  const expenseId = created.expense.id;

  // Two people refund 60 each at the same moment: only one fits.
  const racing = await Promise.all(["race-aaaaaaaa", "race-bbbbbbbb"].map((id) =>
    send(finance, "/credits/refund", { expenseId, amount: 60, title: "Return", clientRequestId: id })));
  assert.deepEqual(racing.map((r: Response) => r.status).sort(), [201, 400]);

  // The same request sent twice (a retry) creates one refund.
  const retry = await Promise.all([1, 2].map(() => send(finance, "/credits/refund", { expenseId, amount: 10, title: "Bottle opener", clientRequestId: "retry-12345678" })));
  const ids = await Promise.all(retry.map(async (r: Response) => (await r.json()).credit.id));
  assert.equal(ids[0], ids[1]);
  assert.equal(await prisma.expenseCredit.count({ where: { clientRequestId: "retry-12345678" } }), 1);

  const credits = await prisma.expenseCredit.findMany({ where: { expenseId }, include: { splits: true } });
  assert.equal(credits.reduce((s: number, c: any) => s + Number(c.amount), 0), 70);
  const perMember: Record<string, number> = {};
  for (const c of credits) for (const s of c.splits) perMember[s.memberId] = (perMember[s.memberId] ?? 0) + Number(s.amount);
  assert.deepEqual(perMember, { m1: 42, m2: 28 });

  // m2 has 12 left; 13 for m2 alone is too much.
  const tooMuch = await send(finance, "/credits/refund", { expenseId, amount: 13, title: "Return", mode: "member", memberId: "m2" });
  assert.equal(tooMuch.status, 400);

  // The purchase can't shrink below what was refunded, or change currency.
  assert.equal((await send(expenses, `/${expenseId}`, { amount: 50 }, "PATCH")).status, 400);
  assert.equal((await send(expenses, `/${expenseId}`, { currency: "USD" }, "PATCH")).status, 400);
  assert.equal((await send(expenses, `/${expenseId}`, { amount: 120 }, "PATCH")).status, 200);
  assert.equal((await send(expenses, `/${expenseId}`, { amount: 100 }, "PATCH")).status, 200);

  // Someone from another household sees and touches nothing.
  as("u9");
  assert.equal((await send(finance, "/credits/refund", { expenseId, amount: 1, title: "x" })).status, 404);
  assert.equal((await (await send(finance, "/credits", undefined, "GET")).json()).credits.length, 0);
  assert.equal((await send(finance, `/credits/${credits[0].id}`, { title: "hijack" }, "PATCH")).status, 404);
  assert.equal((await send(finance, `/credits/${credits[0].id}`, undefined, "DELETE")).status, 404);
  assert.equal((await send(finance, `/refundable/${expenseId}`, undefined, "GET")).status, 404);
  assert.equal(await prisma.expenseCredit.count({ where: { expenseId } }), 2);
});

test("balances, settle-up, analytics and export include refunds and deposits", options, async () => {
  const { prisma, expenses, finance } = mods;
  as("u1");
  // u2 returns bottles worth 3.00 that m1 and m2 paid for
  const deposit = await send(finance, "/credits/deposit", { amount: 3, title: "Pfand", participantIds: ["m1", "m2"], receivedById: "u2", clientRequestId: "pfand-1234567" });
  assert.equal(deposit.status, 201);

  // Purchase 100 paid by u1 (m1 60, m2 40) minus refunds 70 received by u1
  // (m1 42, m2 28) plus the deposit: m1 is owed 30 - 18 + 1.50 = 13.50.
  const settle = await (await send(expenses, "/settle-up", undefined, "GET")).json();
  assert.deepEqual(settle.settlements.map((s: any) => [s.from, s.to, s.amount]), [["m2", "m1", 13.5]]);

  const analytics = await (await send(expenses, "/analytics?period=month", undefined, "GET")).json();
  assert.equal(analytics.totalSpend, 27);
  assert.equal(analytics.totalCredits, 73);

  const csv = await (await send(expenses, "/export?format=csv&ids=1", undefined, "GET")).text();
  assert.match(csv, /,-60\.00,EUR,.*,refund,/);
  assert.match(csv, /,-3\.00,EUR,.*,deposit,/);

  // Deleting the purchase removes its refunds; the deposit stays.
  const expense = await prisma.expense.findFirst({ where: { householdId: "h1" } });
  assert.equal((await send(expenses, `/${expense.id}`, undefined, "DELETE")).status, 200);
  assert.deepEqual((await prisma.expenseCredit.findMany({ where: { householdId: "h1" } })).map((c: any) => c.kind), ["deposit"]);
});

test("default split: saved, scaled when someone leaves, removed when nobody is left", options, async () => {
  const { prisma, finance } = mods;
  as("u1");
  assert.equal((await send(finance, "/split-default", { splitType: "percentage", members: [{ memberId: "m1", percentage: 50 }, { memberId: "m2", percentage: 25 }, { memberId: "m4", percentage: 25 }] }, "PUT")).status, 200);
  as("u9");
  assert.equal((await (await send(finance, "/split-default", undefined, "GET")).json()).splitDefault, null);
  as("u1");
  await prisma.$transaction(async (tx: any) => {
    await mods.cleanMemberDeparture(tx, "h1", "u4");
    await tx.householdMember.delete({ where: { id: "m4" } });
  });
  const saved = (await (await send(finance, "/split-default", undefined, "GET")).json()).splitDefault;
  assert.deepEqual(saved.members.map((m: any) => [m.memberId, Number(m.percentage)]).sort(), [["m1", 66.67], ["m2", 33.33]]);
});

import assert from "node:assert/strict";
import { test, afterEach, mock } from "node:test";
import { Decimal } from "@prisma/client-runtime-utils";
import { auth } from "../src/auth.js";
import { prisma } from "../src/lib/prisma.js";
import { savedSplitRows, recalculatedRows, renormalizePercentages, removeMemberFromFinanceSplits, addMemberToFinanceSplits } from "../src/lib/finance-splits.js";
import { planRefund, planDeposit, refundableShares, applyCreditsToTally } from "../src/lib/expense-credits.js";
import subscriptions from "../src/routes/subscriptions.js";
import finance from "../src/routes/finance.js";

const restores: (() => void)[] = [];
function stub(object: any, key: string, impl: (...args: any[]) => any) { const original = object[key]; const fn = mock.fn(impl); object[key] = fn; restores.push(() => { object[key] = original; }); return fn; }
afterEach(() => { for (const restore of restores.splice(0).reverse()) restore(); mock.restoreAll(); });
function session(userId = "u1", householdId = "h1") {
  stub(auth.api, "getSession", async () => ({ response: { user: { id: userId, email: "test@example.com", name: "Test" } }, headers: new Headers() }));
  stub(prisma.householdMember, "findFirst", async ({ where }: any) => {
    if (where.userId === userId && !where.householdId) return { id: "m1", userId, householdId, role: "MEMBER" };
    if (where.householdId === householdId && ["u1", "u2"].includes(where.userId)) return { id: where.userId === "u1" ? "m1" : "m2" };
    return null;
  });
}
function req(body: unknown, method = "POST") { return { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }; }
const amounts = (rows: { memberId: string; amount: Decimal }[]) => rows.map((r) => [r.memberId, r.amount.toFixed(2)]);
const d = (v: number | string) => new Decimal(v);
/** badRequest() throws an HTTPException whose readable text is in its response. */
async function rejects(fn: () => unknown, pattern: RegExp) {
  try { fn(); } catch (err: any) { const body = await err.getResponse().json(); assert.match(body.error, pattern); return; }
  assert.fail("Expected a 400 error");
}

// ── Recurring bill splits ──

test("rent split 60/40 keeps its percentages when the rent changes", () => {
  const rows = savedSplitRows(d(1200), "percentage", ["a", "b"], [{ memberId: "a", percentage: 60 }, { memberId: "b", percentage: 40 }]);
  assert.deepEqual(amounts(rows), [["a", "720.00"], ["b", "480.00"]]);
  assert.deepEqual(amounts(recalculatedRows(d(1250), "percentage", rows)), [["a", "750.00"], ["b", "500.00"]]);
});

test("equal, shares and fixed bills add up to the exact total", () => {
  assert.deepEqual(amounts(savedSplitRows(d(100), "equal", ["a", "b", "c"], undefined)), [["a", "33.34"], ["b", "33.33"], ["c", "33.33"]]);
  const shares = savedSplitRows(d(10), "shares", ["a", "b", "c"], [{ memberId: "a", shares: 2 }, { memberId: "b", shares: 1 }, { memberId: "c", shares: 0 }]);
  assert.deepEqual(amounts(shares), [["a", "6.67"], ["b", "3.33"]]);
  assert.deepEqual(amounts(recalculatedRows(d(20.01), "shares", shares)), [["a", "13.34"], ["b", "6.67"]]);
  const fixed = savedSplitRows(d(50), "fixed", ["a", "b"], [{ memberId: "a", amount: 30 }, { memberId: "b", amount: 20 }]);
  assert.deepEqual(amounts(fixed), [["a", "30.00"], ["b", "20.00"]]);
  // A subset of people can share an equal bill
  assert.deepEqual(amounts(savedSplitRows(d(9.99), "equal", ["a", "b", "c"], [{ memberId: "a" }, { memberId: "c" }])), [["a", "5.00"], ["c", "4.99"]]);
});

test("invalid recurring splits are rejected", () => {
  assert.throws(() => savedSplitRows(d(100), "percentage", ["a", "b"], [{ memberId: "a", percentage: 60 }, { memberId: "b", percentage: 30 }]));
  assert.throws(() => savedSplitRows(d(100), "fixed", ["a", "b"], [{ memberId: "a", amount: 60 }, { memberId: "b", amount: 30 }]));
  assert.throws(() => savedSplitRows(d(100), "fixed", ["a", "b"], [{ memberId: "a", amount: 60.005 }, { memberId: "b", amount: 39.995 }]));
  assert.throws(() => savedSplitRows(d(100), "equal", ["a"], [{ memberId: "outsider" }]));
  assert.throws(() => savedSplitRows(d(100), "equal", ["a"], [{ memberId: "a" }, { memberId: "a" }]));
  assert.throws(() => savedSplitRows(d(100), "shares", ["a"], [{ memberId: "a", shares: 0 }]));
  // Fixed amounts can't follow a new total on their own
  const fixed = savedSplitRows(d(50), "fixed", ["a", "b"], [{ memberId: "a", amount: 30 }, { memberId: "b", amount: 20 }]);
  assert.throws(() => recalculatedRows(d(60), "fixed", fixed));
});

test("percentages scale back to 100 when someone leaves", () => {
  const out = renormalizePercentages([d(60), d(25)]).map((v) => v.toFixed(2));
  assert.deepEqual(out, ["70.59", "29.41"]);
  assert.deepEqual(renormalizePercentages([d(33.33), d(33.33)]).map((v) => v.toFixed(2)), ["50.00", "50.00"]);
});

function fakeTx(state: { subscriptions: any[]; members: string[]; splitDefault?: any }) {
  const writes: any[] = [];
  return {
    writes,
    tx: {
      subscription: {
        findMany: async ({ where }: any) => state.subscriptions.filter((s) =>
          where.splits?.some ? s.splits.some((x: any) => x.memberId === where.splits.some.memberId)
            : where.splits?.none ? !s.splits.some((x: any) => x.memberId === where.splits.none.memberId) && s.includeNewMembers && s.splitType === "equal" : true),
        update: async (args: any) => { writes.push(["subscription.update", args]); },
      },
      subscriptionSplit: {
        deleteMany: async (args: any) => { writes.push(["split.deleteMany", args]); },
        createMany: async ({ data }: any) => { writes.push(["split.createMany", data.map((r: any) => [r.subscriptionId, r.memberId, new Decimal(r.amount).toFixed(2), r.percentage ? new Decimal(r.percentage).toFixed(2) : null])]); },
      },
      householdMember: { findMany: async ({ where }: any) => state.members.filter((id) => id !== where.id?.not).map((id) => ({ id })) },
      expenseSplitDefault: { findUnique: async () => state.splitDefault ?? null, delete: async (args: any) => { writes.push(["default.delete", args]); } },
      expenseSplitDefaultMember: {
        deleteMany: async (args: any) => { writes.push(["defaultMember.deleteMany", args]); },
        update: async ({ where, data }: any) => { writes.push(["defaultMember.update", where.id, new Decimal(data.percentage).toFixed(2)]); },
      },
    } as any,
  };
}

test("someone moving out: their part moves to the people who stay", async () => {
  const split = (memberId: string, amount: number, percentage: number | null = null) => ({ memberId, amount: d(amount), percentage: percentage === null ? null : d(percentage), shares: null });
  const { tx, writes } = fakeTx({
    members: ["a", "b", "c"],
    subscriptions: [
      { id: "rent", amount: d(1200), splitType: "percentage", splits: [split("a", 600, 50), split("b", 360, 30), split("c", 240, 20)] },
      { id: "net", amount: d(30), splitType: "equal", splits: [split("a", 10), split("b", 10), split("c", 10)] },
      { id: "gym", amount: d(40), splitType: "fixed", splits: [split("c", 40)] },
    ],
    splitDefault: { id: "def", splitType: "percentage", members: [{ id: "da", memberId: "a", percentage: d(60) }, { id: "dc", memberId: "c", percentage: d(40) }] },
  });
  await removeMemberFromFinanceSplits(tx, "h1", "c");
  const created = writes.filter((w) => w[0] === "split.createMany").map((w) => w[1]);
  assert.deepEqual(created[0], [["rent", "a", "750.00", "62.50"], ["rent", "b", "450.00", "37.50"]]);
  assert.deepEqual(created[1], [["net", "a", "15.00", null], ["net", "b", "15.00", null]]);
  // Nobody left on the gym bill: everyone who stays shares it equally
  assert.deepEqual(created[2], [["gym", "a", "20.00", null], ["gym", "b", "20.00", null]]);
  assert.ok(writes.some((w) => w[0] === "subscription.update" && w[1].data.splitType === "equal"));
  assert.ok(writes.some((w) => w[0] === "defaultMember.update" && w[1] === "da" && w[2] === "100.00"));
});

test("someone moving in joins only equal bills that include new people", async () => {
  const split = (memberId: string, amount: number) => ({ memberId, amount: d(amount), percentage: null, shares: null });
  const { tx, writes } = fakeTx({
    members: ["a", "b", "c"],
    subscriptions: [
      { id: "net", amount: d(30), splitType: "equal", includeNewMembers: true, splits: [split("a", 15), split("b", 15)] },
      { id: "car", amount: d(30), splitType: "equal", includeNewMembers: false, splits: [split("a", 15), split("b", 15)] },
    ],
  });
  await addMemberToFinanceSplits(tx, "h1", "c");
  const created = writes.filter((w) => w[0] === "split.createMany").map((w) => w[1]);
  assert.equal(created.length, 1);
  assert.deepEqual(created[0], [["net", "a", "10.00", null], ["net", "b", "10.00", null], ["net", "c", "10.00", null]]);
});

// ── Refunds and deposits ──

const purchase = { amount: d(100), splits: [{ memberId: "a", amount: d(60) }, { memberId: "b", amount: d(40) }] };

test("a refund lowers shares in proportion, for one person, or as entered", () => {
  assert.deepEqual(amounts(planRefund({ expense: purchase, otherCredits: [], amount: d(30), mode: "proportional" })), [["a", "18.00"], ["b", "12.00"]]);
  assert.deepEqual(amounts(planRefund({ expense: purchase, otherCredits: [], amount: d(25), mode: "member", memberId: "b" })), [["b", "25.00"]]);
  assert.deepEqual(amounts(planRefund({ expense: purchase, otherCredits: [], amount: d(10), mode: "custom", splits: [{ memberId: "a", amount: 7.5 }, { memberId: "b", amount: 2.5 }] })), [["a", "7.50"], ["b", "2.50"]]);
  // Odd cents still add up
  const odd = planRefund({ expense: { amount: d(10), splits: [{ memberId: "a", amount: d(3.34) }, { memberId: "b", amount: d(3.33) }, { memberId: "c", amount: d(3.33) }] }, otherCredits: [], amount: d(1), mode: "proportional" });
  assert.equal(odd.reduce((v, s) => v.add(s.amount), d(0)).toFixed(2), "1.00");
});

test("refunds can't credit more than the purchase or someone's share", async () => {
  const earlier = [{ amount: d(80), splits: [{ memberId: "a", amount: d(48) }, { memberId: "b", amount: d(32) }] }];
  assert.equal(refundableShares({ expense: purchase, otherCredits: earlier }).refundable.toFixed(2), "20.00");
  await rejects(() => planRefund({ expense: purchase, otherCredits: earlier, amount: d(20.01), mode: "proportional" }), /more than what's left/);
  await rejects(() => planRefund({ expense: purchase, otherCredits: [], amount: d(41), mode: "member", memberId: "b" }), /only 40.00/);
  assert.throws(() => planRefund({ expense: purchase, otherCredits: [], amount: d(10), mode: "member", memberId: "outsider" }));
  await rejects(() => planRefund({ expense: purchase, otherCredits: [], amount: d(10), mode: "custom", splits: [{ memberId: "a", amount: 5 }] }), /add up/);
  await rejects(() => planRefund({ expense: purchase, otherCredits: [], amount: d(45), mode: "custom", splits: [{ memberId: "b", amount: 45 }] }), /more than their share/);
  // A person whose share is used up can't be credited again
  const bRefunded = [{ amount: d(40), splits: [{ memberId: "b", amount: d(40) }] }];
  assert.throws(() => planRefund({ expense: purchase, otherCredits: bRefunded, amount: d(1), mode: "member", memberId: "b" }));
  assert.deepEqual(amounts(planRefund({ expense: purchase, otherCredits: bRefunded, amount: d(6), mode: "proportional" })), [["a", "6.00"]]);
});

test("bottle deposits split between chosen people", () => {
  assert.deepEqual(amounts(planDeposit(d(0.75), ["a", "b", "c"], ["a", "b"], undefined).splits), [["a", "0.38"], ["b", "0.37"]]);
  assert.equal(planDeposit(d(3), ["a", "b", "c"], undefined, undefined).splits.length, 3);
  assert.throws(() => planDeposit(d(3), ["a"], ["outsider"], undefined));
  assert.throws(() => planDeposit(d(3), ["a", "b"], undefined, [{ memberId: "a", amount: 1 }]));
});

test("credits lower the receiver's paid and the split members' owed", () => {
  const tally = new Map<string, { paid: number; owed: number }>();
  applyCreditsToTally([{ amount: "30", currency: "EUR", receivedById: "u1", splits: [{ memberId: "m1", amount: "18" }, { memberId: "m2", amount: "12" }] }], new Map([["u1", "m1"], ["u2", "m2"]]), (a) => a, tally);
  assert.deepEqual(Object.fromEntries(tally), { m1: { paid: -30, owed: -18 }, m2: { paid: 0, owed: -12 } });
  // Net effect: m1 now owes m2 the 12 that came back on m2's share.
  const net = (id: string) => tally.get(id)!.paid - tally.get(id)!.owed;
  assert.equal(net("m1") + net("m2"), 0);
  assert.equal(net("m2"), 12);
});

// ── Routes ──

test("subscription with 60/40 split stores percentages; fixed bill needs new amounts for a new total", async () => {
  session();
  stub(prisma.householdMember, "findMany", async () => [{ id: "m1" }, { id: "m2" }]);
  let saved: any;
  stub(prisma.subscription, "create", async ({ data }: any) => { saved = data; return { id: "s1", ...data }; });
  const res = await subscriptions.request("/", req({ name: "Rent", amount: 1200, frequency: "monthly", category: "Housing", splitType: "percentage", splits: [{ memberId: "m1", percentage: 60 }, { memberId: "m2", percentage: 40 }] }));
  assert.equal(res.status, 201);
  assert.deepEqual(saved.splits.create.map((s: any) => [s.memberId, s.amount.toFixed(2), s.percentage.toFixed(0)]), [["m1", "720.00", "60"], ["m2", "480.00", "40"]]);
  assert.equal(saved.includeNewMembers, false);

  stub(prisma.subscription, "findFirst", async () => ({ id: "s2", amount: d(50), splitType: "fixed", splits: [{ memberId: "m1", amount: d(30), percentage: null, shares: null }, { memberId: "m2", amount: d(20), percentage: null, shares: null }] }));
  const write = stub(prisma, "$transaction", async () => { throw new Error("Must not write"); });
  const patch = await subscriptions.request("/s2", req({ amount: 60 }, "PATCH"));
  assert.equal(patch.status, 400);
  assert.equal(write.mock.callCount(), 0);
});

test("subscription split rejects people from another household", async () => {
  session();
  stub(prisma.householdMember, "findMany", async () => [{ id: "m1" }, { id: "m2" }]);
  const write = stub(prisma.subscription, "create", async () => { throw new Error("Must not write"); });
  const res = await subscriptions.request("/", req({ name: "Rent", amount: 100, frequency: "monthly", category: "Housing", splitType: "equal", splits: [{ memberId: "m1" }, { memberId: "other-household" }] }));
  assert.equal(res.status, 400);
  assert.equal(write.mock.callCount(), 0);
});

test("refund for another household's purchase is not found and writes nothing", async () => {
  session();
  stub(prisma.expenseCredit, "findUnique", async () => null);
  stub(prisma, "$transaction", async (fn: any) => fn(prisma));
  stub(prisma, "$queryRaw", async () => []);
  const write = stub(prisma.expenseCredit, "create", async () => { throw new Error("Must not write"); });
  const res = await finance.request("/credits/refund", req({ expenseId: "foreign", amount: 5, title: "Return", clientRequestId: "req-12345678" }));
  assert.equal(res.status, 404);
  assert.equal(write.mock.callCount(), 0);
});

test("retrying a refund with the same request id returns the first one", async () => {
  session();
  stub(prisma.expenseCredit, "findUnique", async () => ({ id: "c1", kind: "refund", expenseId: "e1", amount: d(5), splits: [] }));
  const write = stub(prisma, "$transaction", async () => { throw new Error("Must not write"); });
  const res = await finance.request("/credits/refund", req({ expenseId: "e1", amount: 5, title: "Return", clientRequestId: "req-12345678" }));
  assert.equal(res.status, 200);
  assert.equal((await res.json() as any).credit.id, "c1");
  assert.equal(write.mock.callCount(), 0);
  // The same id for a different purchase is refused, not silently replayed
  const other = await finance.request("/credits/refund", req({ expenseId: "e2", amount: 5, title: "Return", clientRequestId: "req-12345678" }));
  assert.equal(other.status, 400);
});

test("refund over the remaining amount is rejected inside the locked transaction", async () => {
  session();
  stub(prisma.expenseCredit, "findUnique", async () => null);
  stub(prisma, "$transaction", async (fn: any) => fn(prisma));
  const lock = stub(prisma, "$queryRaw", async () => [{ id: "e1" }]);
  stub(prisma.expense, "findUnique", async () => ({ id: "e1", amount: d(100), currency: "EUR", category: "groceries", splits: purchase.splits }));
  stub(prisma.expenseCredit, "findMany", async () => [{ amount: d(90), splits: [{ memberId: "a", amount: d(54) }, { memberId: "b", amount: d(36) }] }]);
  const write = stub(prisma.expenseCredit, "create", async () => { throw new Error("Must not write"); });
  const res = await finance.request("/credits/refund", req({ expenseId: "e1", amount: 15, title: "Return" }));
  assert.equal(res.status, 400);
  assert.match((await res.json() as any).error, /10.00/);
  assert.equal(lock.mock.callCount(), 1);
  assert.equal(write.mock.callCount(), 0);
});

test("deposit receiver and participants must belong to the household; negative amounts are refused", async () => {
  session();
  stub(prisma.expenseCredit, "findUnique", async () => null);
  stub(prisma.householdMember, "findMany", async () => [{ id: "m1" }, { id: "m2" }]);
  const write = stub(prisma.expenseCredit, "create", async () => { throw new Error("Must not write"); });
  assert.equal((await finance.request("/credits/deposit", req({ amount: 2.5, title: "Pfand", receivedById: "stranger" }))).status, 400);
  assert.equal((await finance.request("/credits/deposit", req({ amount: 2.5, title: "Pfand", participantIds: ["m1", "m9"] }))).status, 400);
  assert.equal((await finance.request("/credits/deposit", req({ amount: -2.5, title: "Pfand" }))).status, 400);
  assert.equal(write.mock.callCount(), 0);
});

test("default split must total 100% and only use household members", async () => {
  session();
  stub(prisma.householdMember, "findMany", async () => [{ id: "m1" }, { id: "m2" }]);
  const write = stub(prisma, "$transaction", async () => { throw new Error("Must not write"); });
  assert.equal((await finance.request("/split-default", req({ splitType: "percentage", members: [{ memberId: "m1", percentage: 60 }, { memberId: "m2", percentage: 30 }] }, "PUT"))).status, 400);
  assert.equal((await finance.request("/split-default", req({ splitType: "equal", members: [{ memberId: "m1" }, { memberId: "x" }] }, "PUT"))).status, 400);
  assert.equal(write.mock.callCount(), 0);
});

test("credits of another household can't be changed or deleted", async () => {
  session();
  stub(prisma.expenseCredit, "findFirst", async ({ where }: any) => { assert.equal(where.householdId, "h1"); return null; });
  const del = stub(prisma.expenseCredit, "delete", async () => { throw new Error("Must not write"); });
  assert.equal((await finance.request("/credits/c9", req({ title: "x" }, "PATCH"))).status, 404);
  assert.equal((await finance.request("/credits/c9", { method: "DELETE" })).status, 404);
  assert.equal(del.mock.callCount(), 0);
});

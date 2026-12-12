import assert from "node:assert/strict";
import { test, afterEach, mock } from "node:test";
import { Decimal } from "@prisma/client-runtime-utils";
import { auth } from "../src/auth.js";
import { prisma } from "../src/lib/prisma.js";
import { recalculatedRows, savedSplitRows, removeMemberFromFinanceSplits, type SavedSplitRow } from "../src/lib/finance-splits.js";
import finance from "../src/routes/finance.js";

/**
 * Two fixes found by the household API integration run:
 * - a refund copy that waited on the purchase lock replays the first refund
 *   instead of failing the limit check against it
 * - recurring bills saved before weights were stored ("percentage" with NULL
 *   percentages, or an old type like "custom") split a new total by their old amounts
 */

const restores: (() => void)[] = [];
function stub(object: any, key: string, impl: (...args: any[]) => any) { const original = object[key]; const fn = mock.fn(impl); object[key] = fn; restores.push(() => { object[key] = original; }); return fn; }
afterEach(() => { for (const restore of restores.splice(0).reverse()) restore(); mock.restoreAll(); });

const d = (v: number | string) => new Decimal(v);
const amounts = (rows: { memberId: string; amount: Decimal }[]) => rows.map((r) => [r.memberId, r.amount.toFixed(2)]);
const row = (memberId: string, amount: number, percentage: number | null = null, shares: number | null = null): SavedSplitRow =>
  ({ memberId, amount: d(amount), percentage: percentage === null ? null : d(percentage), shares: shares === null ? null : d(shares) });
async function rejects(fn: () => unknown, pattern: RegExp) {
  try { await fn(); } catch (err: any) { const body = await err.getResponse().json(); assert.match(body.error, pattern); return; }
  assert.fail("Expected a 400 error");
}

// ── Refund retries racing on the purchase lock ──

function session(userId = "u1", householdId = "h1") {
  stub(auth.api, "getSession", async () => ({ response: { user: { id: userId, email: "test@example.com", name: "Test" } }, headers: new Headers() }));
  stub(prisma.householdMember, "findFirst", async ({ where }: any) => {
    if (where.userId === userId && !where.householdId) return { id: "m1", userId, householdId, role: "MEMBER" };
    if (where.householdId === householdId && where.userId === userId) return { id: "m1" };
    return null;
  });
}
const req = (body: unknown) => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const first = { id: "c1", householdId: "h1", kind: "refund", expenseId: "e1", amount: d(60), splits: [{ memberId: "m1", amount: d(60) }] };

/** Before the lock nothing is stored yet; once the lock is ours, the first copy has committed. */
function lockedRace(stored: any) {
  const lookups: any[] = [];
  let calls = 0;
  stub(prisma.expenseCredit, "findUnique", async (args: any) => { lookups.push(args.where); return calls++ === 0 ? null : stored; });
  stub(prisma, "$transaction", async (fn: any) => fn(prisma));
  const lock = stub(prisma, "$queryRaw", async () => [{ id: "e1" }]);
  stub(prisma.expense, "findUnique", async () => ({ id: "e1", amount: d(60), currency: "EUR", category: "household", splits: [{ memberId: "m1", amount: d(60) }] }));
  const plan = stub(prisma.expenseCredit, "findMany", async () => { throw new Error("Must not plan against the first copy"); });
  const write = stub(prisma.expenseCredit, "create", async () => { throw new Error("Must not write twice"); });
  return { lookups, lock, plan, write };
}

test("a full refund copy that waited on the lock gets the first refund back (200, replayed)", async () => {
  session();
  const { lookups, lock, plan, write } = lockedRace(first);
  const res = await finance.request("/credits/refund", req({ expenseId: "e1", amount: 60, title: "Return", clientRequestId: "race-12345678" }));
  assert.equal(res.status, 200);
  const body = await res.json() as any;
  assert.equal(body.replayed, true);
  assert.equal(body.credit.id, "c1");
  assert.equal(lock.mock.callCount(), 1);
  assert.equal(plan.mock.callCount(), 0);
  assert.equal(write.mock.callCount(), 0);
  // Both lookups are scoped to the caller's household
  assert.deepEqual(lookups, [1, 2].map(() => ({ householdId_clientRequestId: { householdId: "h1", clientRequestId: "race-12345678" } })));
});

test("the same request id with another amount or purchase is refused under the lock, not replayed", async () => {
  session();
  const { write } = lockedRace(first);
  const res = await finance.request("/credits/refund", req({ expenseId: "e1", amount: 30, title: "Return", clientRequestId: "race-12345678" }));
  assert.equal(res.status, 400);
  assert.match((await res.json() as any).error, /already used/);
  assert.equal(write.mock.callCount(), 0);
  restores.splice(0).reverse().forEach((r) => r());

  session();
  const deposit = lockedRace({ ...first, kind: "deposit", expenseId: null });
  const asDeposit = await finance.request("/credits/refund", req({ expenseId: "e1", amount: 60, title: "Return", clientRequestId: "race-12345678" }));
  assert.equal(asDeposit.status, 400);
  assert.equal(deposit.write.mock.callCount(), 0);
});

test("a plain retry before the lock still replays without opening a transaction", async () => {
  session();
  stub(prisma.expenseCredit, "findUnique", async () => first);
  const tx = stub(prisma, "$transaction", async () => { throw new Error("Must not write"); });
  const res = await finance.request("/credits/refund", req({ expenseId: "e1", amount: 60, title: "Return", clientRequestId: "race-12345678" }));
  assert.equal(res.status, 200);
  assert.equal(tx.mock.callCount(), 0);
  const changed = await finance.request("/credits/refund", req({ expenseId: "e1", amount: 59.99, title: "Return", clientRequestId: "race-12345678" }));
  assert.equal(changed.status, 400);
});

// ── Recurring bills saved before weights were stored ──

test("legacy 'percentage' bill without percentages splits a new total by its old amounts", () => {
  const rows = recalculatedRows(d(50), "percentage", [row("a", 20), row("b", 20)]);
  assert.deepEqual(amounts(rows), [["a", "25.00"], ["b", "25.00"]]);
  // Nothing invented: the bill still has no stored percentages
  assert.ok(rows.every((r) => r.percentage === null && r.shares === null));
  // Uneven old amounts, cents assigned deterministically and adding up exactly
  const uneven = recalculatedRows(d(20), "percentage", [row("a", 10.79), row("b", 7.2)]);
  assert.deepEqual(amounts(uneven), [["a", "12.00"], ["b", "8.00"]]);
  assert.deepEqual(amounts(recalculatedRows(d(20), "percentage", [row("a", 10.79), row("b", 7.2)])), amounts(uneven));
  const thirds = recalculatedRows(d(10), "percentage", [row("a", 15), row("b", 15), row("c", 15)]);
  assert.deepEqual(amounts(thirds), [["a", "3.34"], ["b", "3.33"], ["c", "3.33"]]);
});

test("legacy 'shares' and other old types follow the old amounts too", () => {
  assert.deepEqual(amounts(recalculatedRows(d(20), "shares", [row("a", 30), row("b", 10)])), [["a", "15.00"], ["b", "5.00"]]);
  assert.deepEqual(amounts(recalculatedRows(d(20), "custom", [row("a", 30), row("b", 10)])), [["a", "15.00"], ["b", "5.00"]]);
  // Old amounts of zero leave no proportion to keep: everyone counts the same
  assert.deepEqual(amounts(recalculatedRows(d(9), "percentage", [row("a", 0), row("b", 0), row("c", 0)])), [["a", "3.00"], ["b", "3.00"], ["c", "3.00"]]);
});

test("bills with stored weights keep using them; half-stored weights are refused", async () => {
  assert.deepEqual(amounts(recalculatedRows(d(100), "percentage", [row("a", 10, 70), row("b", 90, 30)])), [["a", "70.00"], ["b", "30.00"]]);
  assert.deepEqual(amounts(recalculatedRows(d(9), "shares", [row("a", 1, null, 2), row("b", 1, null, 1)])), [["a", "6.00"], ["b", "3.00"]]);
  await rejects(() => recalculatedRows(d(50), "percentage", [row("a", 20, 50), row("b", 20)]), /no saved part/);
  // New splits are validated as before; the legacy rule never applies to them
  await rejects(() => savedSplitRows(d(50), "percentage", ["a", "b"], [{ memberId: "a" }, { memberId: "b" }]), /at least one person/);
  await rejects(() => savedSplitRows(d(50), "percentage", ["a", "b"], [{ memberId: "a", percentage: 60 }, { memberId: "b", percentage: 30 }]), /add up to 100/);
});

test("someone leaving a legacy percentage bill: their part follows the old amounts, percentages stay empty", async () => {
  const writes: any[] = [];
  const tx: any = {
    subscription: {
      findMany: async () => [
        { id: "net", amount: d(60), splitType: "percentage", splits: [row("a", 10), row("b", 20), row("c", 30)] },
        { id: "mixed", amount: d(10), splitType: "shares", splits: [row("a", 5, null, 1), row("b", 3), row("c", 2, null, 1)] },
      ],
      update: async (args: any) => { writes.push(["subscription.update", args]); },
    },
    subscriptionSplit: {
      deleteMany: async () => {},
      createMany: async ({ data }: any) => { writes.push(["split.createMany", data.map((r: any) => [r.subscriptionId, r.memberId, new Decimal(r.amount).toFixed(2), r.percentage])]); },
    },
    householdMember: { findMany: async () => [{ id: "a" }, { id: "b" }] },
    expenseSplitDefault: { findUnique: async () => null },
  };
  await removeMemberFromFinanceSplits(tx, "h1", "c");
  const created = writes.filter((w) => w[0] === "split.createMany").map((w) => w[1]);
  assert.deepEqual(created[0], [["net", "a", "20.00", null], ["net", "b", "40.00", null]]);
  // Half-stored weights don't block leaving; the old amounts decide
  assert.deepEqual(created[1], [["mixed", "a", "6.25", null], ["mixed", "b", "3.75", null]]);
  assert.ok(!writes.some((w) => w[0] === "subscription.update"));
});

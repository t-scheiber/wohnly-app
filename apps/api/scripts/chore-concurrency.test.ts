/**
 * Races the real PostgreSQL household checks found: identical swap requests
 * and answers sent at the same time, and assignees whose rows share one
 * createdAt. A small in-memory store stands in for PostgreSQL's serializable
 * isolation: every transaction reads committed rows, and a transaction that
 * writes after another one committed since it started fails with P2034.
 */
import assert from "node:assert/strict";
import { test, afterEach, mock } from "node:test";
import { addDays, startOfDay } from "date-fns";
import { auth } from "../src/auth.js";
import { prisma } from "../src/lib/prisma.js";
import chores from "../src/routes/chores.js";
import {
  SERIALIZABLE_ATTEMPTS,
  assignmentOrder,
  completeChore,
  isSerializationFailure,
  lockChores,
  orderedAssignmentRows,
  sortAssignments,
  toWorkloadChore,
} from "../src/lib/chore-planning.js";
import { dayKey, projectWorkload, type WorkloadSwap } from "../src/lib/chore-workload.js";

const restores: (() => void)[] = [];
function stub(object: any, key: string, impl: (...args: any[]) => any) {
  const original = object[key];
  const fn = mock.fn(impl);
  object[key] = fn;
  restores.push(() => { object[key] = original; });
  return fn;
}
afterEach(() => { for (const restore of restores.splice(0).reverse()) restore(); mock.restoreAll(); });

function session(memberId: string, householdId = "h1") {
  stub(auth.api, "getSession", async () => ({ response: { user: { id: `u-${memberId}`, email: "test@example.com", name: "Test" } }, headers: new Headers() }));
  stub(prisma.householdMember, "findFirst", async () => ({ id: memberId, userId: `u-${memberId}`, householdId, role: "MEMBER", displayName: memberId }));
}
function req(body: unknown, method = "POST") { return { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }; }

const today = startOfDay(new Date());
const tomorrow = dayKey(addDays(today, 1));

function matches(row: any, where: Record<string, any>) {
  return Object.entries(where).every(([key, value]) =>
    value && typeof value === "object" && "in" in value ? value.in.includes(row[key]) : row[key] === value);
}

/** Rows and a serializable $transaction with first-committer-wins writes. */
function householdDb(options: { swaps?: any[]; racers?: number } = {}) {
  const swaps: any[] = options.swaps ?? [];
  let version = 0;
  let entered = 0;
  let release!: () => void;
  const bothIn = new Promise<void>((resolve) => { release = resolve; });
  let nextId = 1;
  const locks: string[] = [];

  const transaction = stub(prisma, "$transaction", async (fn: any, opts: any) => {
    assert.equal(opts?.isolationLevel, "Serializable");
    // The first racing transactions wait for each other, so all read before any commits.
    if (++entered >= (options.racers ?? 2)) release();
    await bothIn;
    const snapshot = version;
    const writes: (() => void)[] = [];
    const tx = {
      // The chore row locks swap requests and answers take; c1 is the only chore.
      $queryRaw: async (_sql: TemplateStringsArray, choreId: string, householdId: string) => {
        locks.push(choreId);
        return householdId === "h1" ? [{ id: choreId }] : [];
      },
      choreSwap: {
        findFirst: async ({ where }: any) => swaps.find((s) => matches(s, where)) ?? null,
        findMany: async ({ where }: any) => swaps.filter((s) => matches(s, { householdId: where.householdId, status: where.status })),
        create: async ({ data }: any) => {
          const row = { id: `s${nextId++}`, status: "pending", fulfilledAt: null, returnFulfilledAt: null, createdAt: new Date(), ...data };
          writes.push(() => swaps.push(row));
          return row;
        },
        update: async ({ where, data }: any) => {
          const row = { ...swaps.find((s) => s.id === where.id), ...data };
          writes.push(() => Object.assign(swaps.find((s) => s.id === where.id), data));
          return row;
        },
      },
      chore: {
        findMany: async () => [{
          id: "c1", frequency: "daily", dayOfWeek: null, dayOfMonth: null, lastCompleted: null, createdAt: addDays(today, -30),
          rotate: false, rotateIndex: 0, effortWeight: 2, assignments: [{ id: "a1", memberId: "m1", createdAt: addDays(today, -30) }],
        }],
      },
      householdMember: { findMany: async () => [{ id: "m1" }, { id: "m2" }, { id: "m3" }] },
      household: { findUnique: async () => ({ breakModeStart: null, breakModeEnd: null }) },
    };
    const result = await fn(tx);
    if (writes.length > 0) {
      if (version !== snapshot) throw Object.assign(new Error("could not serialize access"), { code: "P2034" });
      for (const write of writes) write();
      version++;
    }
    return result;
  });

  // Committed reads outside a transaction.
  stub(prisma.choreSwap, "findFirst", async ({ where }: any) => swaps.find((s) => matches(s, where)) ?? null);
  stub(prisma.householdMember, "count", async ({ where }: any) => where.id.in.length);
  stub(prisma.chore, "count", async () => 1);
  stub(prisma.householdMember, "findUnique", async ({ where }: any) => ({ userId: `u-${where.id}` }));
  // notifySwap looks up the target's language first: each call is one push.
  const pushes = stub(prisma.user, "findUnique", async () => { throw new Error("push skipped in tests"); });
  return { swaps, pushes, transaction, locks };
}

async function send(path: string, body: unknown) {
  const res = await chores.request(path, req(body));
  return { status: res.status, json: (await res.json()) as any };
}

test("two simultaneous identical swap requests save one swap and answer 201 plus a 200 duplicate", async () => {
  session("m1");
  const db = householdDb();
  const body = { choreId: "c1", date: tomorrow, fromMemberId: "m1", toMemberId: "m2" };

  const results = await Promise.all([send("/swaps", body), send("/swaps", body)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 201]);
  const duplicate = results.find((r) => r.status === 200)!.json;
  const created = results.find((r) => r.status === 201)!.json;
  assert.equal(duplicate.duplicate, true);
  assert.equal(created.duplicate, false);
  assert.equal(duplicate.swap.id, created.swap.id);
  assert.equal(db.swaps.length, 1);
  assert.equal(db.pushes.mock.callCount(), 1);
  // The loser ran once more and found the winner's row.
  assert.equal(db.transaction.mock.callCount(), 3);
});

test("a simultaneous request for the same turn to someone else is still a conflict", async () => {
  session("m1");
  const db = householdDb();
  const results = await Promise.all([
    send("/swaps", { choreId: "c1", date: tomorrow, fromMemberId: "m1", toMemberId: "m2" }),
    send("/swaps", { choreId: "c1", date: tomorrow, fromMemberId: "m1", toMemberId: "m3" }),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  assert.equal(results.find((r) => r.status === 409)!.json.code, "already_swapped");
  assert.equal(db.swaps.length, 1);
  assert.equal(db.pushes.mock.callCount(), 1);
});

test("another member's identical request is not treated as a duplicate of yours", async () => {
  const db = householdDb({
    swaps: [{ id: "s0", householdId: "h1", choreId: "c1", occurrenceDate: tomorrow, fromMemberId: "m1", toMemberId: "m2", requestedById: "m1", returnChoreId: null, returnDate: null, status: "pending" }],
    racers: 1,
  });
  session("m2");
  const res = await send("/swaps", { choreId: "c1", date: tomorrow, fromMemberId: "m1", toMemberId: "m2" });
  assert.equal(res.status, 409);
  assert.equal(res.json.code, "already_swapped");
  assert.equal(db.swaps.length, 1);
  assert.equal(db.pushes.mock.callCount(), 0);
});

test("when every attempt loses, an exact saved request still answers as a duplicate", async () => {
  session("m1");
  const saved = { id: "s0", householdId: "h1", choreId: "c1", occurrenceDate: tomorrow, fromMemberId: "m1", toMemberId: "m2", requestedById: "m1", returnChoreId: null, returnDate: null, status: "pending" };
  const db = householdDb({ swaps: [saved] });
  const always = stub(prisma, "$transaction", async () => { throw Object.assign(new Error("could not serialize access"), { code: "P2034" }); });
  const body = { choreId: "c1", date: tomorrow, fromMemberId: "m1", toMemberId: "m2" };

  const res = await send("/swaps", body);
  assert.equal(res.status, 200);
  assert.equal(res.json.duplicate, true);
  assert.equal(res.json.swap.id, "s0");
  assert.equal(always.mock.callCount(), SERIALIZABLE_ATTEMPTS);
  assert.equal(db.pushes.mock.callCount(), 0);

  db.swaps.length = 0;
  const conflict = await send("/swaps", body);
  assert.equal(conflict.status, 409);
  assert.equal(conflict.json.code, "conflict");
});

function pendingSwap() {
  return { id: "s1", householdId: "h1", choreId: "c1", occurrenceDate: tomorrow, fromMemberId: "m1", toMemberId: "m2", requestedById: "m1", returnChoreId: null, returnDate: null, status: "pending", fulfilledAt: null, returnFulfilledAt: null };
}

for (const accept of [true, false]) {
  const answer = accept ? "accepted" : "declined";
  test(`two simultaneous identical answers (${answer}) save once and push once`, async () => {
    session("m2");
    const db = householdDb({ swaps: [pendingSwap()] });
    const results = await Promise.all([send("/swaps/s1/respond", { accept }), send("/swaps/s1/respond", { accept })]);
    assert.deepEqual(results.map((r) => r.status), [200, 200]);
    assert.deepEqual(results.map((r) => r.json.duplicate).sort(), [false, true]);
    assert.equal(db.swaps[0].status, answer);
    assert.equal(db.pushes.mock.callCount(), 1);
  });
}

test("a simultaneous accept and decline: the first wins, the other gets a 409", async () => {
  session("m2");
  const db = householdDb({ swaps: [pendingSwap()] });
  const results = await Promise.all([send("/swaps/s1/respond", { accept: true }), send("/swaps/s1/respond", { accept: false })]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const loser = results.find((r) => r.status === 409)!.json;
  assert.equal(loser.code, db.swaps[0].status);
  assert.equal(db.pushes.mock.callCount(), 1);
});

test("the requester can't answer, even through the retry path", async () => {
  session("m1");
  const db = householdDb({ swaps: [{ ...pendingSwap(), status: "accepted" }] });
  stub(prisma, "$transaction", async () => { throw Object.assign(new Error("could not serialize access"), { code: "P2034" }); });
  const res = await send("/swaps/s1/respond", { accept: true });
  assert.equal(res.status, 409);
  assert.equal(res.json.code, "conflict");
  assert.equal(db.pushes.mock.callCount(), 0);
});

test("a simultaneous second withdraw answers as a duplicate, a withdraw after an answer is a 409", async () => {
  session("m1");
  // This request read the row as pending; the other withdraw committed before its update.
  let reads = [pendingSwap(), { ...pendingSwap(), status: "cancelled" }];
  const findFirst = stub(prisma.choreSwap, "findFirst", async () => reads.shift());
  stub(prisma.choreSwap, "updateMany", async () => ({ count: 0 }));
  const res = await send("/swaps/s1/cancel", {});
  assert.equal(res.status, 200);
  assert.equal(res.json.duplicate, true);
  assert.equal(findFirst.mock.callCount(), 2);

  reads = [pendingSwap(), { ...pendingSwap(), status: "accepted" }];
  const late = await send("/swaps/s1/cancel", {});
  assert.equal(late.status, 409);
  assert.equal(late.json.code, "accepted");
});

test("new and edited chores keep the picked assignee order with distinct timestamps", async () => {
  session("m1");
  stub(prisma.householdMember, "count", async ({ where }: any) => where.id.in.length);
  const create = stub(prisma.chore, "create", async ({ data }: any) => ({ id: "c1", ...data }));
  const res = await chores.request("/", req({ title: "Bins", frequency: "weekly", rotate: true, assigneeIds: ["m3", "m1", "m2"] }));
  assert.equal(res.status, 201);
  const data = create.mock.calls[0].arguments[0];
  const rows = data.data.assignments.create;
  assert.deepEqual(rows.map((r: any) => r.memberId), ["m3", "m1", "m2"]);
  assert.ok(rows[0].createdAt < rows[1].createdAt && rows[1].createdAt < rows[2].createdAt);
  assert.deepEqual(data.include.assignments.orderBy, assignmentOrder());

  stub(prisma.chore, "findFirst", async () => ({ id: "c1", householdId: "h1", restockName: null, assignments: [] }));
  stub(prisma, "$transaction", async (fn: any) => fn(prisma));
  stub(prisma, "$queryRaw", async (_sql: any, id: string) => [{ id }]);
  stub(prisma.choreAssignment, "deleteMany", async () => ({ count: 3 }));
  const createMany = stub(prisma.choreAssignment, "createMany", async () => ({ count: 2 }));
  stub(prisma.chore, "update", async () => ({ id: "c1" }));
  const patch = await chores.request("/c1", req({ assigneeIds: ["m2", "m1"] }, "PATCH"));
  assert.equal(patch.status, 200);
  const edited = createMany.mock.calls[0].arguments[0].data;
  assert.deepEqual(edited.map((r: any) => [r.choreId, r.memberId]), [["c1", "m2"], ["c1", "m1"]]);
  assert.ok(edited[0].createdAt < edited[1].createdAt);
});

test("legacy assignments that share a createdAt sort the same way whatever order the rows arrive in", () => {
  const at = new Date(2026, 0, 1);
  const a = { id: "cl0aaa", memberId: "a", createdAt: at };
  const b = { id: "cl0bbb", memberId: "b", createdAt: at };
  const base = { id: "c1", frequency: "daily", dayOfWeek: null, dayOfMonth: null, lastCompleted: null, createdAt: at, rotate: true, rotateIndex: 1, effortWeight: 2 };
  assert.deepEqual(toWorkloadChore({ ...base, assignments: [a, b] }).assigneeIds, ["a", "b"]);
  assert.deepEqual(toWorkloadChore({ ...base, assignments: [b, a] }).assigneeIds, ["a", "b"]);
  assert.deepEqual(sortAssignments([b, a]).map((x) => x.memberId), ["a", "b"]);
  // A later row still follows creation time, whatever its ID.
  assert.deepEqual(sortAssignments([{ ...a, createdAt: new Date(at.getTime() + 1) }, b]).map((x) => x.memberId), ["b", "a"]);
  assert.deepEqual(orderedAssignmentRows(["x", "y"], at).map((r) => r.createdAt.getTime() - at.getTime()), [0, 1]);
});

test("the chore list names the same current person for tied legacy rows in either order", async () => {
  session("m1");
  const at = new Date(2026, 0, 1);
  const rowA = { id: "cl0aaa", memberId: "a", createdAt: at, member: { id: "a", displayName: "A" } };
  const rowB = { id: "cl0bbb", memberId: "b", createdAt: at, member: { id: "b", displayName: "B" } };
  let rows = [rowA, rowB];
  const findMany = stub(prisma.chore, "findMany", async () => [{
    id: "c1", householdId: "h1", frequency: "daily", dayOfWeek: null, dayOfMonth: null, lastCompleted: null, createdAt: at,
    rotate: true, rotateIndex: 1, effortWeight: 2, assignments: rows, restockImage: null,
  }]);
  stub(prisma.choreSwap, "findMany", async () => []);
  stub(prisma.household, "findUnique", async () => ({ breakModeStart: null, breakModeEnd: null }));
  stub(prisma.householdMember, "findMany", async () => [{ id: "a" }, { id: "b" }]);

  const first: any = await (await chores.request("/", { method: "GET" })).json();
  rows = [rowB, rowA];
  const second: any = await (await chores.request("/", { method: "GET" })).json();
  assert.equal(first.chores[0].currentAssignee.id, "b");
  assert.equal(second.chores[0].currentAssignee.id, "b");
  assert.deepEqual(second.chores[0].assignments.map((x: any) => x.memberId), ["a", "b"]);
  assert.deepEqual(findMany.mock.calls[0].arguments[0].include.assignments.orderBy, assignmentOrder());
});

test("after a one-time swap is done, the ordinary rotation carries on, even with tied legacy rows", async () => {
  const monday = new Date(2026, 11, 14);
  const at = new Date(2026, 0, 1);
  const a = { id: "cl0aaa", memberId: "a", createdAt: at };
  const b = { id: "cl0bbb", memberId: "b", createdAt: at };
  const stored = {
    id: "c1", householdId: "h1", frequency: "daily", dayOfWeek: null, dayOfMonth: null, lastCompleted: null, createdAt: at,
    rotate: true, rotateIndex: 0, effortWeight: 2, restockEnabled: false, restockName: null, restockQuantity: null,
    restockEncrypted: false, restockNonce: null, restockEncryptionEpoch: 1, assignments: [b, a],
  };
  const swap: WorkloadSwap = { id: "s1", choreId: "c1", occurrenceDate: dayKey(monday), fromMemberId: "a", toMemberId: "b", requestedById: "a", status: "accepted", fulfilledAt: null };
  const swapUpdates: any[] = [];
  const choreUpdates: any[] = [];
  const tx: any = {
    choreCompletion: { create: async ({ data }: any) => ({ id: "done1", ...data }) },
    householdMember: { update: async () => ({}) },
    choreSwap: { findMany: async () => [swap], update: async (args: any) => { swapUpdates.push(args); return {}; } },
    household: { findUnique: async () => ({ breakModeStart: null, breakModeEnd: null }) },
    chore: { update: async (args: any) => { choreUpdates.push(args); return { ...stored, ...args.data }; } },
  };

  // b does Monday, a's turn, through the swap.
  const now = new Date(2026, 11, 14, 18);
  const result = await completeChore(tx, { chore: stored, memberId: "b", userId: "u-b", now });
  assert.equal(result.swapId, "s1");
  assert.deepEqual(swapUpdates[0].data, { fulfilledAt: now });
  assert.equal(choreUpdates[0].data.rotateIndex, 1);
  assert.deepEqual(choreUpdates[0].include.assignments.orderBy, assignmentOrder());

  // Tuesday is b's regular turn and Wednesday a's, whichever order the rows come back in.
  for (const assignments of [[a, b], [b, a]]) {
    const after = toWorkloadChore({ ...stored, assignments, rotateIndex: 1, lastCompleted: now });
    const next = projectWorkload([after], [{ ...swap, fulfilledAt: now }], ["a", "b"], { from: monday, days: 3 });
    assert.deepEqual(next.occurrences.map((o) => [o.date, o.memberIds[0]]), [[dayKey(addDays(monday, 1)), "b"], [dayKey(addDays(monday, 2)), "a"]]);
  }
});

/** What a chore row lock throws when it waited on a completion that then committed. */
function lockConflict() {
  return Object.assign(new Error("Raw query failed. Code: `40001`"), {
    code: "P2010",
    meta: { driverAdapterError: { cause: { kind: "TransactionWriteConflict", originalCode: "40001" } } },
  });
}

test("a row lock's serialization error counts as a retryable conflict, other raw errors don't", () => {
  assert.equal(isSerializationFailure(lockConflict()), true);
  assert.equal(isSerializationFailure({ code: "P2010", meta: { driverAdapterError: { cause: { kind: "postgres", originalCode: "40P01" } } } }), true);
  assert.equal(isSerializationFailure({ code: "P2010", meta: { driverAdapterError: { cause: { kind: "postgres", originalCode: "42601" } } } }), false);
  assert.equal(isSerializationFailure({ code: "P2034" }), true);
  assert.equal(isSerializationFailure({ code: "P2002" }), false);
});

test("chore locks go in ID order, once per chore, and stop at a chore from another household", async () => {
  const taken: string[] = [];
  const tx: any = { $queryRaw: async (_sql: any, id: string, householdId: string) => { taken.push(id); return householdId === "h1" && id !== "zz" ? [{ id }] : []; } };
  assert.equal(await lockChores(tx, ["c2", "c1", "c2"], "h1"), true);
  assert.deepEqual(taken, ["c1", "c2"]);
  taken.length = 0;
  assert.equal(await lockChores(tx, ["zz", "c1"], "h1"), false);
  assert.deepEqual(taken, ["c1", "zz"]);
});

test("a swap request with a return turn locks both chores in ID order before reading the schedule", async () => {
  session("m1");
  const db = householdDb({ racers: 1 });
  stub(prisma.chore, "count", async () => 2);
  const res = await send("/swaps", { choreId: "c1", date: tomorrow, fromMemberId: "m1", toMemberId: "m2", returnChoreId: "c0", returnDate: tomorrow });
  // c0 isn't on the schedule, so the request fails its check, after the locks.
  assert.equal(res.status, 409);
  assert.deepEqual(db.locks, ["c0", "c1"]);
});

test("an accept whose chore lock lost to a simultaneous completion retries and checks the new schedule", async () => {
  session("m2");
  const db = householdDb({ swaps: [pendingSwap()], racers: 1 });
  const original = (prisma as any).$transaction;
  let attempts = 0;
  // The first attempt's lock waited on a completion and failed when it committed.
  stub(prisma, "$transaction", async (fn: any, opts: any) => {
    attempts++;
    if (attempts === 1) return original(async (tx: any) => fn({ ...tx, $queryRaw: async () => { throw lockConflict(); } }), opts);
    return original(fn, opts);
  });
  const res = await send("/swaps/s1/respond", { accept: true });
  assert.equal(res.status, 200);
  assert.equal(res.json.swap.status, "accepted");
  assert.equal(attempts, 2);
  assert.equal(db.swaps[0].status, "accepted");
  assert.deepEqual(db.locks, ["c1"]);
});

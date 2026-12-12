/**
 * Completions racing each other, and completions next to accepted swaps.
 * A small in-memory store stands in for PostgreSQL: the chore row lock
 * (SELECT ... FOR UPDATE) makes a second transaction wait until the first one
 * commits, and every read inside a transaction sees committed rows.
 */
import assert from "node:assert/strict";
import { test, afterEach, mock } from "node:test";
import { addDays, startOfDay } from "date-fns";
import { auth } from "../src/auth.js";
import { prisma } from "../src/lib/prisma.js";
import chores from "../src/routes/chores.js";
import { completionFulfilsSwap, completionIdFor } from "../src/lib/chore-planning.js";
import { dayKey, type WorkloadSwap } from "../src/lib/chore-workload.js";

const restores: (() => void)[] = [];
function stub(object: any, key: string, impl: (...args: any[]) => any) {
  const original = object[key];
  const fn = mock.fn(impl);
  object[key] = fn;
  restores.push(() => { object[key] = original; });
  return fn;
}
afterEach(() => { for (const restore of restores.splice(0).reverse()) restore(); mock.restoreAll(); });

const today = startOfDay(new Date());
const todayKey = dayKey(today);
const tomorrowKey = dayKey(addDays(today, 1));

/** Each request names its member in a header; member "x9" lives in another household. */
function sessions() {
  stub(auth.api, "getSession", async ({ headers }: any) => ({
    response: { user: { id: headers.get("x-test-user"), email: "test@example.com", name: "Test" } },
    headers: new Headers(),
  }));
  stub(prisma.householdMember, "findFirst", async ({ where }: any) => {
    const id = String(where.userId).replace(/^u-/, "");
    return { id, userId: where.userId, householdId: id === "x9" ? "other" : "h1", role: "MEMBER", displayName: id };
  });
}

function send(memberId: string, path: string, body: unknown, method = "POST") {
  return chores.request(path, {
    method,
    headers: { "content-type": "application/json", "x-test-user": `u-${memberId}` },
    body: JSON.stringify(body),
  }).then(async (res) => ({ status: res.status, json: (await res.json()) as any }));
}

/**
 * One household with one rotating daily chore (m1, m2, m3, in that order) and
 * a restock item. `racers` transactions wait for each other at the start, so
 * all of them read before any commits, as two phones tapping at once would.
 */
function choreDb(options: { chore?: Record<string, unknown>; swaps?: any[]; racers?: number } = {}) {
  const at = addDays(today, -30);
  const chore: any = {
    id: "c1", householdId: "h1", title: "Bins", frequency: "daily", dayOfWeek: null, dayOfMonth: null,
    lastCompleted: null, lastDoneBy: null, createdAt: at, rotate: true, rotateIndex: 0, effortWeight: 2,
    restockEnabled: true, restockName: "CIPHER", restockQuantity: null, restockEncrypted: true,
    restockNonce: "NONCE", restockEncryptionEpoch: 4,
    ...options.chore,
  };
  const assignments = ["m1", "m2", "m3"].map((memberId, i) => ({ id: `a${i}`, choreId: "c1", memberId, createdAt: new Date(at.getTime() + i) }));
  const swaps: any[] = options.swaps ?? [];
  const completions: any[] = [];
  const items: any[] = [];
  const points = new Map<string, number>();

  const read = (include?: any) => ({
    ...chore,
    assignments: assignments.map((a) => (include?.assignments?.include?.member ? { ...a, member: { id: a.memberId } } : { ...a })),
  });
  const choreTable = {
    findFirst: async ({ where, include }: any) => (where.id === chore.id && where.householdId === chore.householdId ? read(include) : null),
    findUnique: async ({ where, include }: any) => (where.id === chore.id ? read(include) : null),
    update: async ({ data, include }: any) => { Object.assign(chore, data); return read(include); },
  };
  const completionTable = {
    findUnique: async ({ where }: any) => completions.find((c) => c.id === where.id) ?? null,
    create: async ({ data }: any) => {
      const id = data.id ?? `done${completions.length + 1}`;
      if (completions.some((c) => c.id === id)) throw Object.assign(new Error("unique"), { code: "P2002" });
      const row = { ...data, id };
      completions.push(row);
      return row;
    },
  };
  const itemTable = {
    findUnique: async ({ where }: any) => items.find((i) => i.id === where.id) ?? null,
    findFirst: async ({ where }: any) => items.find((i) => i.sourceChoreId === where.sourceChoreId && !i.checked) ?? null,
    create: async ({ data }: any) => { items.push({ checked: false, ...data }); return { id: data.id }; },
  };
  const tables = {
    chore: choreTable,
    choreCompletion: completionTable,
    shoppingItem: itemTable,
    householdMember: {
      update: async ({ where, data }: any) => { points.set(where.id, (points.get(where.id) ?? 0) + data.points.increment); return {}; },
    },
    choreSwap: {
      findMany: async ({ where }: any) => swaps.filter((s) => s.householdId === where.householdId && s.status === where.status),
      update: async ({ where, data }: any) => Object.assign(swaps.find((s) => s.id === where.id), data),
    },
    household: { findUnique: async () => ({ breakModeStart: null, breakModeEnd: null }) },
    choreAssignment: { deleteMany: async () => ({ count: 0 }), createMany: async () => ({ count: 0 }) },
  };

  // Committed reads outside a transaction: the PATCH pre-read and the replay after a P2002.
  stub(prisma.chore, "findFirst", choreTable.findFirst);
  stub(prisma.choreCompletion, "findUnique", completionTable.findUnique);
  stub(prisma.shoppingItem, "findUnique", itemTable.findUnique);

  let lockTail = Promise.resolve();
  let entered = 0;
  let release!: () => void;
  const allIn = new Promise<void>((resolve) => { release = resolve; });
  const locks: string[] = [];

  const transaction = stub(prisma, "$transaction", async (fn: any) => {
    if (++entered >= (options.racers ?? 1)) release();
    await allIn;
    const held: (() => void)[] = [];
    const tx = {
      ...tables,
      $queryRaw: async (_sql: TemplateStringsArray, choreId: string, householdId: string) => {
        if (choreId !== chore.id || householdId !== chore.householdId) return [];
        const previous = lockTail;
        let unlock!: () => void;
        lockTail = new Promise<void>((resolve) => { unlock = resolve; });
        held.push(unlock);
        await previous;
        locks.push(choreId);
        return [{ id: choreId }];
      },
    };
    try {
      return await fn(tx);
    } finally {
      for (const unlock of held) unlock();
    }
  });

  return { chore, swaps, completions, items, points, locks, transaction };
}

test("two members completing at once each take one turn, earn their points and list the item once", async () => {
  sessions();
  const db = choreDb({ racers: 2 });
  const results = await Promise.all([
    send("m1", "/c1/complete", { requestId: "tap-m1-0001", lastSpare: true }),
    send("m2", "/c1/complete", { requestId: "tap-m2-0001", lastSpare: true }),
  ]);
  assert.deepEqual(results.map((r) => r.status), [200, 200]);
  assert.deepEqual(results.map((r) => r.json.duplicate), [false, false]);
  // Both moved the rotation on from what the other one saved: m1 -> m2 -> m3.
  assert.equal(db.chore.rotateIndex, 2);
  assert.equal(db.completions.length, 2);
  assert.deepEqual([...db.points.entries()].sort(), [["m1", 20], ["m2", 20]]);
  assert.equal(db.items.length, 1);
  assert.deepEqual(results.map((r) => r.json.restock.status).sort(), ["added", "already_listed"]);
  assert.deepEqual(db.locks, ["c1", "c1"]);
});

test("the same request sent twice at once completes once and answers the copy as a duplicate", async () => {
  sessions();
  const db = choreDb({ racers: 2 });
  const body = { requestId: "tap-m1-0002", lastSpare: true };
  const results = await Promise.all([send("m1", "/c1/complete", body), send("m1", "/c1/complete", body)]);
  assert.deepEqual(results.map((r) => r.status), [200, 200]);
  assert.deepEqual(results.map((r) => r.json.duplicate).sort(), [false, true]);
  assert.equal(db.completions.length, 1);
  assert.equal(db.completions[0].id, completionIdFor("c1", body.requestId));
  assert.equal(db.points.get("m1"), 20);
  assert.equal(db.chore.rotateIndex, 1);
  assert.equal(db.items.length, 1);
  assert.deepEqual(results.map((r) => r.json.restock), [
    { status: "added", itemId: db.items[0].id },
    { status: "added", itemId: db.items[0].id },
  ]);
});

test("a retry after the first answer replays it without a second turn", async () => {
  sessions();
  const db = choreDb();
  const body = { requestId: "tap-m2-0003" };
  const first = await send("m2", "/c1/complete", body);
  const again = await send("m2", "/c1/complete", body);
  assert.equal(first.json.duplicate, false);
  assert.equal(again.json.duplicate, true);
  assert.equal(db.chore.rotateIndex, 1);
  assert.equal(db.points.get("m2"), 20);
});

test("an older app's PATCH completion and a new completion at once both count", async () => {
  sessions();
  const db = choreDb({ racers: 2 });
  const results = await Promise.all([
    send("m1", "/c1", { completed: true }, "PATCH"),
    send("m2", "/c1/complete", { requestId: "tap-m2-0004" }),
  ]);
  assert.deepEqual(results.map((r) => r.status), [200, 200]);
  assert.equal(db.chore.rotateIndex, 2);
  assert.equal(db.completions.length, 2);
  assert.deepEqual([...db.points.entries()].sort(), [["m1", 20], ["m2", 20]]);
  // PATCH completions never ask about the last spare.
  assert.equal(db.items.length, 0);
});

test("two PATCH completions at once move the rotation twice", async () => {
  sessions();
  const db = choreDb({ racers: 2 });
  const results = await Promise.all([
    send("m1", "/c1", { completed: true }, "PATCH"),
    send("m3", "/c1", { completed: true }, "PATCH"),
  ]);
  assert.deepEqual(results.map((r) => r.status), [200, 200]);
  assert.equal(db.chore.rotateIndex, 2);
  assert.equal(db.completions.length, 2);
});

test("a member of another household can't complete the chore by either route", async () => {
  sessions();
  const db = choreDb();
  assert.equal((await send("x9", "/c1/complete", { requestId: "tap-x9-0005", lastSpare: true })).status, 404);
  assert.equal((await send("x9", "/c1", { completed: true }, "PATCH")).status, 404);
  assert.equal(db.completions.length, 0);
  assert.equal(db.items.length, 0);
  assert.equal(db.chore.rotateIndex, 0);
  assert.equal(db.points.size, 0);
});

function acceptedSwap(overrides: Record<string, unknown> = {}) {
  return {
    id: "s1", householdId: "h1", choreId: "c1", occurrenceDate: tomorrowKey, fromMemberId: "m2", toMemberId: "m3",
    returnChoreId: null, returnDate: null, requestedById: "m2", status: "accepted", fulfilledAt: null, returnFulfilledAt: null,
    ...overrides,
  };
}

// Today's turn (m1) is already done, so the next turn is tomorrow: m2's, which m3 took over.
const doneToday = { lastCompleted: today, rotateIndex: 1 };

test("someone else finishing early leaves tomorrow's accepted swap for the member who took it", async () => {
  sessions();
  for (const early of ["m1", "m2"]) {
    const db = choreDb({ chore: doneToday, swaps: [acceptedSwap()] });
    const res = await send(early, "/c1/complete", { requestId: `tap-${early}-0006` });
    assert.equal(res.status, 200);
    assert.equal(db.swaps[0].fulfilledAt, null, `${early} must not use up m3's swap`);
    assert.equal(db.chore.rotateIndex, 2);
    assert.equal(db.points.get(early), 20);
    restores.splice(0).reverse().forEach((restore) => restore());
    sessions();
  }
});

test("the member who took the swap can do the turn early and fulfil it", async () => {
  sessions();
  const db = choreDb({ chore: doneToday, swaps: [acceptedSwap()] });
  const res = await send("m3", "/c1/complete", { requestId: "tap-m3-0007" });
  assert.equal(res.status, 200);
  assert.ok(db.swaps[0].fulfilledAt instanceof Date);
  assert.equal(db.chore.rotateIndex, 2);
});

test("a swapped turn that is due today is done, whoever did it", async () => {
  sessions();
  // No completion yet, so today's turn is m1's, and m1 gave it to m2.
  const db = choreDb({ swaps: [acceptedSwap({ occurrenceDate: todayKey, fromMemberId: "m1", toMemberId: "m2" })] });
  const res = await send("m3", "/c1/complete", { requestId: "tap-m3-0008" });
  assert.equal(res.status, 200);
  assert.ok(db.swaps[0].fulfilledAt instanceof Date);
  assert.equal(db.chore.rotateIndex, 1);
});

test("a normal completion with an accepted swap for the partner fulfils it", async () => {
  sessions();
  const db = choreDb({ swaps: [acceptedSwap({ occurrenceDate: todayKey, fromMemberId: "m1", toMemberId: "m2" })] });
  await send("m2", "/c1/complete", { requestId: "tap-m2-0009" });
  assert.ok(db.swaps[0].fulfilledAt instanceof Date);
});

test("simultaneous completions: the second one is early and only the partner's would use up tomorrow's swap", async () => {
  sessions();
  // m1 does today's turn while m2 taps too; tomorrow's turn is m2's, given to m3.
  const db = choreDb({ racers: 2, swaps: [acceptedSwap()] });
  const results = await Promise.all([
    send("m1", "/c1/complete", { requestId: "tap-m1-0010" }),
    send("m2", "/c1/complete", { requestId: "tap-m2-0010" }),
  ]);
  assert.deepEqual(results.map((r) => r.status), [200, 200]);
  assert.equal(db.chore.rotateIndex, 2);
  assert.equal(db.swaps[0].fulfilledAt, null);
});

test("return turns follow the same rule: the member getting the turn back may do it early", () => {
  const swap: WorkloadSwap = {
    id: "s2", choreId: "c9", occurrenceDate: todayKey, fromMemberId: "m2", toMemberId: "m3",
    returnChoreId: "c1", returnDate: tomorrowKey, requestedById: "m2", status: "accepted",
  };
  assert.equal(completionFulfilsSwap({ swap, side: "return" }, "m2", todayKey), true);
  assert.equal(completionFulfilsSwap({ swap, side: "return" }, "m3", todayKey), false);
  assert.equal(completionFulfilsSwap({ swap, side: "return" }, "m1", todayKey), false);
  assert.equal(completionFulfilsSwap({ swap, side: "return" }, "m1", tomorrowKey), true);
  assert.equal(completionFulfilsSwap({ swap, side: "main" }, "m1", todayKey), true);
});

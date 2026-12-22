import assert from "node:assert/strict";
import { test, afterEach, mock } from "node:test";
import { addDays, startOfDay } from "date-fns";
import { auth } from "../src/auth.js";
import { prisma } from "../src/lib/prisma.js";
import chores from "../src/routes/chores.js";
import {
  checkSwap,
  choreOccurrences,
  currentSwap,
  dayKey,
  parseDayKey,
  projectWorkload,
  suggestBalance,
  type WorkloadChore,
  type WorkloadSwap,
} from "../src/lib/chore-workload.js";
import { completionIdFor, restockItemIdFor } from "../src/lib/chore-planning.js";
import { choreSchemas, restockData } from "../src/lib/chore-validation.js";
import { getChoreOccurrences } from "../../../packages/shared/src/utils/chore-schedule.js";

const restores: (() => void)[] = [];
function stub(object: any, key: string, impl: (...args: any[]) => any) {
  const original = object[key];
  const fn = mock.fn(impl);
  object[key] = fn;
  restores.push(() => { object[key] = original; });
  return fn;
}
afterEach(() => { for (const restore of restores.splice(0).reverse()) restore(); mock.restoreAll(); });
function session(memberId = "m1", householdId = "h1") {
  stub(auth.api, "getSession", async () => ({ response: { user: { id: "u1", email: "test@example.com", name: "Test" } }, headers: new Headers() }));
  stub(prisma.householdMember, "findFirst", async () => ({ id: memberId, userId: "u1", householdId, role: "MEMBER", displayName: "Anna" }));
}
function req(body: unknown, method = "POST") { return { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }; }

// A Monday, so weekly chores land on predictable days.
const MONDAY = new Date(2026, 11, 14);
const key = (offset: number) => dayKey(addDays(MONDAY, offset));

function chore(overrides: Partial<WorkloadChore> & { id: string }): WorkloadChore {
  return {
    frequency: "daily",
    createdAt: addDays(MONDAY, -30),
    lastCompleted: null,
    rotate: true,
    rotateIndex: 0,
    effortWeight: 2,
    assigneeIds: ["a", "b"],
    ...overrides,
  };
}

test("server schedule matches the shared chore schedule", () => {
  const cases = [
    { frequency: "daily", createdAt: new Date(2026, 10, 3) },
    { frequency: "weekly", dayOfWeek: 3, createdAt: new Date(2026, 10, 3) },
    { frequency: "weekly", createdAt: new Date(2026, 10, 6), lastCompleted: new Date(2026, 11, 10) },
    { frequency: "biweekly", dayOfWeek: 1, createdAt: new Date(2026, 9, 1), lastCompleted: new Date(2026, 11, 1) },
    { frequency: "biweekly", dayOfWeek: 1, createdAt: new Date(2026, 9, 1), lastCompleted: new Date(2026, 11, 15) },
    { frequency: "biweekly", dayOfWeek: 1, createdAt: new Date(2026, 9, 1), lastCompleted: new Date(2026, 11, 13) },
    { frequency: "monthly", dayOfMonth: 31, createdAt: new Date(2026, 0, 31) },
    { frequency: "monthly", createdAt: new Date(2026, 11, 20) },
  ];
  for (const c of cases) {
    const start = MONDAY;
    const end = addDays(MONDAY, 75);
    assert.deepEqual(choreOccurrences(c, start, end).map(dayKey), getChoreOccurrences(c, start, end).map(dayKey), c.frequency);
  }
  assert.equal(parseDayKey("2026-02-30"), null);
  assert.equal(parseDayKey("2026-12-14")?.getDay(), 1);
});

test("a biweekly chore done a day late or early comes back two weeks later", () => {
  const next = (lastCompleted: Date) =>
    dayKey(getChoreOccurrences({ frequency: "biweekly", dayOfWeek: 1, createdAt: new Date(2026, 9, 1), lastCompleted }, new Date(2026, 11, 12), new Date(2027, 1, 1)).find((d) => d > lastCompleted)!);
  // Monday 14 December is the planned day.
  assert.equal(next(new Date(2026, 11, 14)), "2026-12-28");
  assert.equal(next(new Date(2026, 11, 15)), "2026-12-28");
  assert.equal(next(new Date(2026, 11, 13)), "2026-12-28");
});

test("rotation hands out turns in order, skips today's finished turn and break days", () => {
  const daily = chore({ id: "dishes", lastCompleted: new Date(2026, 11, 14, 9), rotateIndex: 1 });
  const p = projectWorkload([daily], [], ["a", "b"], { from: MONDAY, days: 4 });
  // Done today, so the turns start tomorrow with the member rotateIndex points at.
  assert.deepEqual(p.occurrences.map((o) => [o.date, o.memberIds[0]]), [[key(1), "b"], [key(2), "a"], [key(3), "b"]]);

  const paused = projectWorkload([chore({ id: "dishes" })], [], ["a", "b"], {
    from: MONDAY, days: 4, breakWindow: { start: addDays(MONDAY, 1), end: addDays(MONDAY, 2) },
  });
  // Break days don't consume a turn, so nobody gets skipped.
  assert.deepEqual(paused.occurrences.map((o) => [o.date, o.memberIds[0]]), [[key(0), "a"], [key(3), "b"]]);
});

test("workload weights by effort and splits shared chores between assignees", () => {
  const p = projectWorkload(
    [
      chore({ id: "bath", frequency: "weekly", dayOfWeek: 2, effortWeight: 5, assigneeIds: ["a"], rotate: false }),
      chore({ id: "trash", frequency: "weekly", dayOfWeek: 4, effortWeight: 1, assigneeIds: ["a", "b"], rotate: false }),
      chore({ id: "plants", frequency: "weekly", dayOfWeek: 5, effortWeight: 3, assigneeIds: [] }),
    ],
    [],
    ["a", "b", "c"],
    { from: MONDAY, days: 7 },
  );
  const load = Object.fromEntries(p.members.map((m) => [m.memberId, m.effort]));
  assert.deepEqual(load, { a: 5.5, b: 0.5, c: 0 });
  assert.equal(p.unassignedEffort, 3);
});

test("balancing suggests the hand-off that narrows the gap most, preferring people who know the chore", () => {
  const list = [
    chore({ id: "bath", frequency: "weekly", dayOfWeek: 2, effortWeight: 4, assigneeIds: ["a", "b"], rotate: true }),
    chore({ id: "floor", frequency: "weekly", dayOfWeek: 3, effortWeight: 4, assigneeIds: ["a"], rotate: false }),
    chore({ id: "dust", frequency: "weekly", dayOfWeek: 5, effortWeight: 2, assigneeIds: ["a"], rotate: false }),
  ];
  const p = projectWorkload(list, [], ["a", "b"], { from: MONDAY, days: 7 });
  const s = suggestBalance(p, list, { todayKey: key(0) });
  assert.ok(s);
  // a has 10, b has 0. Moving 4 points gives 6/4; b already knows "bath".
  assert.deepEqual({ choreId: s.choreId, from: s.fromMemberId, to: s.toMemberId, before: s.spreadBefore, after: s.spreadAfter }, {
    choreId: "bath", from: "a", to: "b", before: 10, after: 2,
  });

  const even = projectWorkload([chore({ id: "dishes" })], [], ["a", "b"], { from: MONDAY, days: 4 });
  assert.equal(suggestBalance(even, [chore({ id: "dishes" })], { todayKey: key(0) }), null);
});

test("swap checks need the giver's own unswapped turn, a different taker and a date in range", () => {
  const list = [chore({ id: "dishes" }), chore({ id: "bath", frequency: "weekly", dayOfWeek: 3, assigneeIds: ["b"], rotate: false })];
  const pending: WorkloadSwap = { id: "s1", choreId: "dishes", occurrenceDate: key(2), fromMemberId: "a", toMemberId: "b", requestedById: "a", status: "pending" };
  const p = projectWorkload(list, [pending], ["a", "b"], { from: MONDAY, days: 14 });

  assert.deepEqual(checkSwap(p, { choreId: "dishes", occurrenceDate: key(0), fromMemberId: "a", toMemberId: "b" }), { ok: true });
  assert.deepEqual(checkSwap(p, { choreId: "dishes", occurrenceDate: key(1), fromMemberId: "a", toMemberId: "b" }), { ok: false, reason: "not_their_turn" });
  assert.deepEqual(checkSwap(p, { choreId: "dishes", occurrenceDate: key(2), fromMemberId: "a", toMemberId: "b" }), { ok: false, reason: "already_swapped" });
  assert.deepEqual(checkSwap(p, { choreId: "dishes", occurrenceDate: key(0), fromMemberId: "a", toMemberId: "a" }), { ok: false, reason: "same_member" });
  assert.deepEqual(checkSwap(p, { choreId: "dishes", occurrenceDate: key(30), fromMemberId: "a", toMemberId: "b" }), { ok: false, reason: "out_of_range" });
  // In return, a takes b's bathroom turn on Wednesday.
  assert.deepEqual(checkSwap(p, { choreId: "dishes", occurrenceDate: key(0), fromMemberId: "a", toMemberId: "b", returnChoreId: "bath", returnDate: key(2) }), { ok: true });
  assert.deepEqual(checkSwap(p, { choreId: "dishes", occurrenceDate: key(0), fromMemberId: "a", toMemberId: "b", returnChoreId: "bath", returnDate: key(3) }), { ok: false, reason: "not_a_turn" });
});

test("an accepted swap moves one turn and the rotation carries on as planned", () => {
  const dishes = chore({ id: "dishes" });
  const swap: WorkloadSwap = { id: "s1", choreId: "dishes", occurrenceDate: key(0), fromMemberId: "a", toMemberId: "b", requestedById: "a", status: "accepted" };
  const p = projectWorkload([dishes], [swap], ["a", "b"], { from: MONDAY, days: 4 });
  assert.deepEqual(p.occurrences.map((o) => o.memberIds[0]), ["b", "b", "a", "b"]);
  assert.equal(p.occurrences[0].swapId, "s1");

  // b completes Monday's turn: the swap is fulfilled and rotateIndex moves on by one.
  assert.equal(currentSwap("dishes", key(0), [swap])?.swap.id, "s1");
  const after = chore({ id: "dishes", rotateIndex: 1, lastCompleted: new Date(2026, 11, 14, 18) });
  const next = projectWorkload([after], [{ ...swap, fulfilledAt: new Date() }], ["a", "b"], { from: MONDAY, days: 3 });
  // Tuesday is b's regular turn, Wednesday a's: exactly as without the swap.
  assert.deepEqual(next.occurrences.map((o) => [o.date, o.memberIds[0]]), [[key(1), "b"], [key(2), "a"]]);
  assert.equal(currentSwap("dishes", key(1), [{ ...swap, fulfilledAt: new Date() }]), null);
});

test("restock settings need a name and a nonce for encrypted names", () => {
  assert.throws(() => restockData({ restockEnabled: true }));
  assert.throws(() => restockData({ restockEnabled: true, restockName: "cipher", restockEncrypted: true }));
  assert.deepEqual(restockData({ restockEnabled: true }, { restockName: "stored" }), { restockEnabled: true });
  assert.deepEqual(restockData({ restockName: null }), {
    restockName: null, restockQuantity: null, restockEncrypted: false, restockNonce: null, restockEncryptionEpoch: 1, restockEnabled: false,
  });
  assert.equal(choreSchemas.complete.safeParse({ requestId: "short" }).success, false);
  assert.equal(choreSchemas.restockImage.safeParse({ content: "x", mimeType: "image/jpeg", encrypted: false, nonce: "n", encryptionEpoch: 1 }).success, false);
});

function storedChore(overrides: Record<string, unknown> = {}) {
  return {
    id: "c1", householdId: "h1", frequency: "monthly", dayOfWeek: null, dayOfMonth: 1, lastCompleted: null,
    createdAt: new Date(2026, 0, 1), rotate: false, rotateIndex: 0, effortWeight: 2,
    restockEnabled: true, restockName: "CIPHER", restockQuantity: null, restockEncrypted: true,
    restockNonce: "NONCE", restockEncryptionEpoch: 4, assignments: [{ memberId: "m1", createdAt: new Date() }],
    ...overrides,
  };
}

function completionStubs(options: { openItem?: boolean } = {}) {
  const created: any[] = [];
  const completions: any[] = [];
  stub(prisma.chore, "findFirst", async ({ where }: any) => (where.householdId === "h1" ? storedChore() : null));
  stub(prisma.chore, "findUnique", async () => storedChore());
  stub(prisma.choreCompletion, "findUnique", async ({ where }: any) => completions.find((c) => c.id === where.id) ?? null);
  stub(prisma.shoppingItem, "findUnique", async ({ where }: any) => created.find((i) => i.id === where.id) ?? null);
  stub(prisma.household, "findUnique", async () => ({ breakModeStart: null, breakModeEnd: null }));
  stub(prisma, "$transaction", async (fn: any) => fn(prisma));
  // lockChore: the row lock only finds the chore inside its own household.
  stub(prisma, "$queryRaw", async (_sql: any, choreId: string, householdId: string) => (householdId === "h1" ? [{ id: choreId }] : []));
  const points = stub(prisma.householdMember, "update", async () => ({}));
  stub(prisma.choreSwap, "findMany", async () => []);
  stub(prisma.choreCompletion, "create", async ({ data }: any) => { completions.push(data); return data; });
  const update = stub(prisma.chore, "update", async ({ data }: any) => ({ ...storedChore(), ...data }));
  stub(prisma.shoppingItem, "findFirst", async () => (options.openItem ? { id: "already" } : null));
  const createItem = stub(prisma.shoppingItem, "create", async ({ data }: any) => { created.push(data); return { id: data.id }; });
  return { created, completions, points, update, createItem };
}

test("last spare copies the encrypted restock item once, even when the request is retried", async () => {
  session();
  const s = completionStubs();
  const body = { requestId: "tap-0001-abcd", lastSpare: true };

  const first = await chores.request("/c1/complete", req(body));
  assert.equal(first.status, 200);
  const json: any = await first.json();
  assert.equal(json.restock.status, "added");
  assert.equal(s.created.length, 1);
  const item = s.created[0];
  // The server copies the cipher as is: same text, nonce and key epoch, never plaintext.
  assert.deepEqual(
    { id: item.id, name: item.name, nonce: item.nonce, encrypted: item.encrypted, epoch: item.encryptionEpoch, personal: item.isPersonal, source: item.sourceChoreId, household: item.householdId },
    { id: restockItemIdFor(completionIdFor("c1", body.requestId)), name: "CIPHER", nonce: "NONCE", encrypted: true, epoch: 4, personal: false, source: "c1", household: "h1" },
  );
  assert.equal(s.completions[0].restockRequested, true);

  const retry = await chores.request("/c1/complete", req(body));
  const retried: any = await retry.json();
  assert.equal(retried.duplicate, true);
  assert.equal(retried.restock.status, "added");
  assert.equal(s.created.length, 1);
  assert.equal(s.completions.length, 1);
  assert.equal(s.points.mock.callCount(), 1);
});

test("a second last spare doesn't list the item twice, and 'no' adds nothing", async () => {
  session();
  const s = completionStubs({ openItem: true });
  const res: any = await (await chores.request("/c1/complete", req({ requestId: "tap-0002-abcd", lastSpare: true }))).json();
  assert.deepEqual(res.restock, { status: "already_listed", itemId: "already" });
  const no: any = await (await chores.request("/c1/complete", req({ requestId: "tap-0003-abcd", lastSpare: false }))).json();
  assert.equal(no.restock.status, "not_requested");
  assert.equal(s.createItem.mock.callCount(), 0);
  assert.equal(s.completions.length, 2);
});

test("chores of another household can't be completed, swapped or given a photo", async () => {
  session("m9", "other");
  const s = completionStubs();
  assert.equal((await chores.request("/c1/complete", req({ requestId: "tap-0004-abcd", lastSpare: true }))).status, 404);
  assert.equal(s.createItem.mock.callCount(), 0);

  stub(prisma.householdMember, "count", async () => 2);
  stub(prisma.chore, "count", async () => 0);
  const swap = { choreId: "c1", date: key(0), fromMemberId: "m9", toMemberId: "m2" };
  assert.equal((await chores.request("/swaps", req(swap))).status, 404);
  assert.equal((await chores.request("/swaps", req({ ...swap, fromMemberId: "m2", toMemberId: "m3" }))).status, 403);

  const upsert = stub(prisma.choreRestockImage, "upsert", async () => ({}));
  const image = { content: "CIPHER", mimeType: "image/jpeg", encrypted: true, nonce: "n", encryptionEpoch: 1 };
  assert.equal((await chores.request("/c1/restock-image", req(image, "PUT"))).status, 404);
  assert.equal((await chores.request("/c1/restock-image", req({ ...image, encrypted: false }, "PUT"))).status, 400);
  assert.equal(upsert.mock.callCount(), 0);
});

test("only the asked member can accept, and the requester can't answer their own request", async () => {
  session("m1");
  const swap = { id: "s1", householdId: "h1", choreId: "c1", occurrenceDate: dayKey(addDays(startOfDay(new Date()), 1)), fromMemberId: "m1", toMemberId: "m2", requestedById: "m1", status: "pending" };
  stub(prisma, "$transaction", async (fn: any) => fn(prisma));
  stub(prisma.choreSwap, "findFirst", async ({ where }: any) => (where.householdId === "h1" ? swap : null));
  const update = stub(prisma.choreSwap, "update", async () => swap);
  const res = await chores.request("/swaps/s1/respond", req({ accept: true }));
  assert.equal(res.status, 403);
  assert.equal(update.mock.callCount(), 0);
});

test("the asked member accepts after a fresh schedule check that ignores the request itself", async () => {
  session("m2");
  const tomorrow = dayKey(addDays(startOfDay(new Date()), 1));
  const swap = { id: "s1", householdId: "h1", choreId: "c1", occurrenceDate: tomorrow, fromMemberId: "m1", toMemberId: "m2", requestedById: "m1", status: "pending", returnChoreId: null, returnDate: null };
  stub(prisma, "$transaction", async (fn: any) => fn(prisma));
  const lock = stub(prisma, "$queryRaw", async (_sql: any, choreId: string) => [{ id: choreId }]);
  stub(prisma.choreSwap, "findFirst", async () => swap);
  stub(prisma.chore, "findMany", async () => [{
    id: "c1", frequency: "daily", dayOfWeek: null, dayOfMonth: null, lastCompleted: null, createdAt: new Date(2026, 0, 1),
    rotate: false, rotateIndex: 0, effortWeight: 3, assignments: [{ memberId: "m1", createdAt: new Date() }],
  }]);
  stub(prisma.householdMember, "findMany", async () => [{ id: "m1" }, { id: "m2" }]);
  stub(prisma.choreSwap, "findMany", async () => [swap]);
  stub(prisma.household, "findUnique", async () => ({ breakModeStart: null, breakModeEnd: null }));
  stub(prisma.householdMember, "findUnique", async () => null);
  const update = stub(prisma.choreSwap, "update", async ({ data }: any) => ({ ...swap, ...data }));
  const res = await chores.request("/swaps/s1/respond", req({ accept: true }));
  assert.equal(res.status, 200);
  assert.equal(update.mock.calls[0].arguments[0].data.status, "accepted");
  // The accept locked the swapped chore, like a completion does.
  assert.deepEqual(lock.mock.calls.map((call) => call.arguments[1]), ["c1"]);

  // Answering again with the same choice is a harmless retry.
  stub(prisma.choreSwap, "findFirst", async () => ({ ...swap, status: "accepted" }));
  const again: any = await (await chores.request("/swaps/s1/respond", req({ accept: true }))).json();
  assert.equal(again.duplicate, true);
  // Changing the answer after accepting isn't possible.
  assert.equal((await chores.request("/swaps/s1/respond", req({ accept: false }))).status, 409);
});

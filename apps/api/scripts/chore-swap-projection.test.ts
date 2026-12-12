import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays } from "date-fns";
import {
  checkSwap,
  currentSwap,
  dayKey,
  projectWorkload,
  type WorkloadChore,
  type WorkloadSwap,
} from "../src/lib/chore-workload.js";
import { completionFulfilsSwap, currentTurn } from "../src/lib/chore-planning.js";

// A Monday. The weekly chores below fall on Wednesday, two days out, so a
// completion on Monday is early.
const MONDAY = new Date(2026, 11, 14);
const key = (offset: number) => dayKey(addDays(MONDAY, offset));
const HOUSEHOLD = ["a", "b", "c"];

function chore(overrides: Partial<WorkloadChore> & { id: string }): WorkloadChore {
  return {
    frequency: "weekly",
    dayOfWeek: 3,
    createdAt: addDays(MONDAY, -30),
    lastCompleted: null,
    rotate: true,
    rotateIndex: 0,
    effortWeight: 2,
    assigneeIds: ["a", "b", "c"],
    ...overrides,
  };
}

function swap(overrides: Partial<WorkloadSwap> = {}): WorkloadSwap {
  return {
    id: "s1", choreId: "trash", occurrenceDate: key(2), fromMemberId: "a", toMemberId: "b",
    requestedById: "a", status: "accepted", ...overrides,
  };
}

/** The chore after `n` early completions on Monday: each moves the rotation on by one. */
const afterEarly = (base: WorkloadChore, n: number) => ({ ...base, rotateIndex: (base.rotateIndex + n) % base.assigneeIds.length, lastCompleted: new Date(2026, 11, 14, 9) });
const turn = (p: ReturnType<typeof projectWorkload>, choreId: string, date: string) => p.occurrences.find((o) => o.choreId === choreId && o.date === date);

test("an accepted swap keeps its taker on the turn after early completions move the rotation", () => {
  const trash = chore({ id: "trash" });
  const s = swap();
  const before = projectWorkload([trash], [s], HOUSEHOLD, { from: MONDAY, days: 14 });
  assert.deepEqual(turn(before, "trash", key(2)), { ...turn(before, "trash", key(2)), memberIds: ["b"], scheduledMemberIds: ["a"], swapId: "s1" });

  // c, then a, finish early. Neither fulfils the swap: Wednesday still belongs to b.
  assert.equal(completionFulfilsSwap({ swap: s, side: "main" }, "c", key(0)), false);
  assert.equal(completionFulfilsSwap({ swap: s, side: "main" }, "a", key(0)), false);
  for (const n of [1, 2]) {
    const p = projectWorkload([afterEarly(trash, n)], [s], HOUSEHOLD, { from: MONDAY, days: 14 });
    const wed = turn(p, "trash", key(2));
    assert.deepEqual(wed?.memberIds, ["b"], `after ${n} early completion(s)`);
    assert.equal(wed?.swapId, "s1");
    assert.deepEqual(wed?.scheduledMemberIds, [["b", "c"][n - 1]]);
    // The displaced member doesn't carry the turn; the next week follows the rotation.
    const turns = Object.fromEntries(p.members.map((m) => [m.memberId, m.turns]));
    assert.equal(turns.b, 1);
    if (n === 2) assert.equal(turns.c, 0);
    assert.deepEqual(turn(p, "trash", key(9))?.memberIds, [["c", "a"][n - 1]]);
    assert.equal(turn(p, "trash", key(9))?.swapId, undefined);
  }

  // The swap still covers the next turn, and b doing it fulfils the swap.
  const twice = afterEarly(trash, 2);
  assert.equal(currentSwap("trash", key(2), [s])?.swap.id, "s1");
  assert.equal(completionFulfilsSwap({ swap: s, side: "main" }, "b", key(0)), true);

  // Once b did it early, the swap no longer moves Wednesday, whoever the rotation puts there.
  for (const rotateIndex of [0, 2]) {
    const done = projectWorkload([{ ...twice, rotateIndex }], [{ ...s, fulfilledAt: new Date() }], HOUSEHOLD, { from: MONDAY, days: 7 });
    assert.deepEqual(turn(done, "trash", key(2))?.memberIds, [["a", "b", "c"][rotateIndex]]);
    assert.equal(turn(done, "trash", key(2))?.swapId, undefined);
  }
});

test("the return leg follows the swap after the return chore's rotation moved", () => {
  const trash = chore({ id: "trash" });
  const bath = chore({ id: "bath", dayOfWeek: 5, rotateIndex: 1 }); // Friday is b's turn.
  const s = swap({ returnChoreId: "bath", returnDate: key(4) });
  const start = projectWorkload([trash, bath], [s], HOUSEHOLD, { from: MONDAY, days: 14 });
  assert.deepEqual(turn(start, "bath", key(4))?.memberIds, ["a"]);

  // b and c finish the bath early, so Friday's schedule now points at a different member.
  for (const n of [1, 2]) {
    const p = projectWorkload([afterEarly(trash, n), afterEarly(bath, n)], [s], HOUSEHOLD, { from: MONDAY, days: 14 });
    assert.deepEqual(turn(p, "trash", key(2))?.memberIds, ["b"]);
    assert.deepEqual(turn(p, "bath", key(4))?.memberIds, ["a"], `after ${n} early bath completion(s)`);
    assert.equal(turn(p, "bath", key(4))?.swapId, "s1");
  }

  // A fulfilled return leg stops pinning a.
  const p = projectWorkload([trash, afterEarly(bath, 1)], [{ ...s, returnFulfilledAt: new Date() }], HOUSEHOLD, { from: MONDAY, days: 7 });
  assert.deepEqual(turn(p, "bath", key(4))?.memberIds, ["c"]);
  assert.equal(turn(p, "bath", key(4))?.swapId, undefined);
});

test("shared chores keep their other members and never gain the taker when the giver left the turn", () => {
  const shared = chore({ id: "trash", rotate: false, assigneeIds: ["a", "c"] });
  const s = swap();
  const p = projectWorkload([shared], [s], HOUSEHOLD, { from: MONDAY, days: 7 });
  assert.deepEqual(turn(p, "trash", key(2))?.memberIds, ["b", "c"]);

  // a is no longer on the shared chore: c keeps the turn alone, b isn't added.
  const without = projectWorkload([{ ...shared, assigneeIds: ["c"] }], [s], HOUSEHOLD, { from: MONDAY, days: 7 });
  assert.deepEqual(turn(without, "trash", key(2))?.memberIds, ["c"]);
  assert.equal(turn(without, "trash", key(2))?.swapId, undefined);
});

test("a taker who left the household doesn't get the turn back", () => {
  const trash = chore({ id: "trash", assigneeIds: ["a", "c"] });
  const s = swap();
  for (const rotateIndex of [0, 1]) {
    const p = projectWorkload([{ ...trash, rotateIndex }], [s], ["a", "c"], { from: MONDAY, days: 7 });
    const wed = turn(p, "trash", key(2));
    assert.deepEqual(wed?.memberIds, [["a", "c"][rotateIndex]]);
    assert.equal(wed?.swapId, undefined);
    assert.ok(!p.members.some((m) => m.memberId === "b"));
  }
});

test("requests and accepts still need the giver's current turn", () => {
  const moved = afterEarly(chore({ id: "trash" }), 1); // Wednesday is now b's.
  const p = projectWorkload([moved], [], HOUSEHOLD, { from: MONDAY, days: 14 });
  assert.deepEqual(checkSwap(p, { choreId: "trash", occurrenceDate: key(2), fromMemberId: "a", toMemberId: "c" }), { ok: false, reason: "not_their_turn" });

  // A pending request whose giver lost the turn only marks it, and accepting it fails the fresh check.
  const pending = swap({ status: "pending", toMemberId: "c" });
  const marked = projectWorkload([moved], [pending], HOUSEHOLD, { from: MONDAY, days: 14 });
  assert.deepEqual(turn(marked, "trash", key(2))?.memberIds, ["b"]);
  assert.equal(turn(marked, "trash", key(2))?.pendingSwapId, "s1");
  const atAccept = projectWorkload([moved], [pending], HOUSEHOLD, { from: MONDAY, days: 14, ignoreSwapId: "s1" });
  assert.deepEqual(checkSwap(atAccept, pending), { ok: false, reason: "not_their_turn" });

  // The turn an accepted swap still covers can't be swapped again, by the taker or the displaced member.
  const held = projectWorkload([afterEarly(chore({ id: "trash" }), 2)], [swap()], HOUSEHOLD, { from: MONDAY, days: 14 });
  assert.deepEqual(checkSwap(held, { choreId: "trash", occurrenceDate: key(2), fromMemberId: "b", toMemberId: "a" }), { ok: false, reason: "already_swapped" });
  assert.deepEqual(checkSwap(held, { choreId: "trash", occurrenceDate: key(2), fromMemberId: "c", toMemberId: "a" }), { ok: false, reason: "already_swapped" });
});

test("the chore list's current turn matches the workload after early completions, on both legs", () => {
  const trash = chore({ id: "trash" });
  const bath = chore({ id: "bath", dayOfWeek: 5, rotateIndex: 1 });
  const s = swap({ returnChoreId: "bath", returnDate: key(4) });
  for (const n of [0, 1, 2]) {
    const chores = [afterEarly(trash, n), afterEarly(bath, n)];
    const p = projectWorkload(chores, [s], HOUSEHOLD, { from: MONDAY, days: 14 });
    for (const [c, date, side, member] of [[chores[0], key(2), "main", "b"], [chores[1], key(4), "return", "a"]] as const) {
      const now = currentTurn(c, [s], HOUSEHOLD, MONDAY);
      assert.deepEqual(now.memberIds, turn(p, c.id, date)?.memberIds, `${c.id} after ${n} early completion(s)`);
      assert.deepEqual(now.memberIds, [member]);
      assert.equal(now.covering?.swap.id, "s1");
      assert.equal(now.covering?.side, side);
    }
  }

  // Once the taker did the turn, the list follows the rotation like the workload.
  const done = { ...s, fulfilledAt: new Date() };
  const after = afterEarly(trash, 2);
  const now = currentTurn(after, [done], HOUSEHOLD, MONDAY);
  assert.deepEqual(now.memberIds, ["c"]);
  assert.equal(now.covering, null);
});

test("the chore list never names a taker who left, and keeps an overdue swap on the current turn", () => {
  const trash = chore({ id: "trash", assigneeIds: ["a", "c"] });
  for (const rotateIndex of [0, 1]) {
    const now = currentTurn({ ...trash, rotateIndex }, [swap()], ["a", "c"], MONDAY);
    assert.deepEqual(now.memberIds, [["a", "c"][rotateIndex]]);
    assert.equal(now.covering, null);
  }

  // Last Wednesday's swap was never done: the next completion fulfils it, so the
  // list shows its taker now, even though the workload starts at today.
  const overdue = swap({ occurrenceDate: key(-5) });
  const now = currentTurn(chore({ id: "trash" }), [overdue], HOUSEHOLD, MONDAY);
  assert.deepEqual(now.memberIds, ["b"]);
  assert.equal(now.covering?.swap.id, "s1");
  assert.equal(currentSwap("trash", key(2), [overdue])?.swap.id, "s1");
  // An overdue swap whose taker left doesn't move the turn either.
  assert.equal(currentTurn(chore({ id: "trash" }), [overdue], ["a", "c"], MONDAY).covering, null);
});

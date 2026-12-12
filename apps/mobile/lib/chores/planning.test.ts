import { test } from "node:test";
import assert from "node:assert/strict";
import type { ChoreWorkload } from "@wohnly/shared";
import {
  dayFromKey,
  formatEffort,
  loadBars,
  myTurns,
  personName,
  returnTurns,
  suggestionAction,
  swapRole,
} from "./planning";

const occ = (choreId: string, date: string, memberIds: string[], extra: object = {}) => ({
  choreId,
  date,
  memberIds,
  scheduledMemberIds: memberIds,
  effortEach: 2,
  effortWeight: 2,
  ...extra,
});

const workload: ChoreWorkload = {
  from: "2026-12-12",
  to: "2026-12-18",
  days: 7,
  occurrences: [
    occ("dishes", "2026-12-11", ["me"]),
    occ("dishes", "2026-12-12", ["me"]),
    occ("dishes", "2026-12-13", ["me"], { pendingSwapId: "s1" }),
    occ("dishes", "2026-12-14", ["ana"]),
    occ("trash", "2026-12-15", ["ana"]),
    occ("trash", "2026-12-16", ["ana"], { swapId: "s2" }),
    occ("bath", "2026-12-17", ["ana", "me"]),
  ],
  members: [
    { memberId: "me", effort: 3, turns: 2 },
    { memberId: "ana", effort: 6, turns: 3 },
  ],
  unassignedEffort: 0,
  suggestion: { choreId: "trash", date: "2026-12-15", fromMemberId: "ana", toMemberId: "me", effort: 2, spreadBefore: 3, spreadAfter: 1 },
  people: [
    { id: "me", displayName: "Me", isMe: true },
    { id: "ana", displayName: "Ana", isMe: false },
  ],
};

test("personName prefers nickname, then name, then email, then the fallback", () => {
  const members = [
    { id: "a", nickname: "Nicki", displayName: "Nicole" },
    { id: "b", displayName: null, email: "b@example.com" },
  ];
  assert.equal(personName("a", members, "?"), "Nicki");
  assert.equal(personName("b", members, "?"), "b@example.com");
  assert.equal(personName("c", members, "Someone"), "Someone");
});

test("dayFromKey keeps the calendar day in local time", () => {
  const d = dayFromKey("2026-12-14");
  assert.deepEqual([d.getFullYear(), d.getMonth(), d.getDate()], [2026, 11, 14]);
});

test("myTurns lists only my free, upcoming turns of that chore", () => {
  const dates = myTurns(workload, "dishes", "me", "2026-12-12").map((o) => o.date);
  assert.deepEqual(dates, ["2026-12-12"]);
});

test("returnTurns skips shared turns, swapped turns and the excluded one", () => {
  const all = returnTurns(workload, "ana", "me", "2026-12-12", null).map((o) => `${o.choreId}@${o.date}`);
  assert.deepEqual(all, ["dishes@2026-12-14", "trash@2026-12-15"]);
  const without = returnTurns(workload, "ana", "me", "2026-12-12", { choreId: "trash", date: "2026-12-15" });
  assert.deepEqual(without.map((o) => o.date), ["2026-12-14"]);
});

test("swapRole tells who has to answer", () => {
  const base = { status: "pending" as const, requestedById: "ana", fromMemberId: "ana", toMemberId: "me" };
  assert.equal(swapRole(base, "me"), "incoming");
  assert.equal(swapRole(base, "ana"), "outgoing");
  assert.equal(swapRole(base, "bob"), "other");
  // An offer: the taker asks, the person giving the turn answers
  const offer = { status: "pending" as const, requestedById: "me", fromMemberId: "ana", toMemberId: "me" };
  assert.equal(swapRole(offer, "ana"), "incoming");
  assert.equal(swapRole({ ...base, status: "accepted" as const }, "bob"), "accepted");
  assert.equal(swapRole({ ...base, status: "declined" as const }, "me"), "other");
});

test("loadBars sorts busiest first and scales to the busiest member", () => {
  const bars = loadBars(workload);
  assert.deepEqual(bars.map((b) => [b.memberId, b.share, b.isMe]), [
    ["ana", 1, false],
    ["me", 0.5, true],
  ]);
  assert.deepEqual(loadBars(undefined), []);
});

test("suggestionAction: the busy member asks, the free member offers, others watch", () => {
  assert.equal(suggestionAction(workload.suggestion, "ana"), "ask");
  assert.equal(suggestionAction(workload.suggestion, "me"), "offer");
  assert.equal(suggestionAction(workload.suggestion, "bob"), null);
  assert.equal(suggestionAction(null, "me"), null);
});

test("formatEffort rounds to one decimal in the app language", () => {
  assert.equal(formatEffort(5.46, "en"), "5.5");
  assert.equal(formatEffort(5.46, "de"), "5,5");
  assert.equal(formatEffort(4, "en"), "4");
});

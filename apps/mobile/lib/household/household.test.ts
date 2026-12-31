/// <reference types="node" />
import { gettingStartedMode } from "./gettingStarted";
import assert from "node:assert/strict";
import test from "node:test";
import { extractJoinCode } from "./joinCode";
import { breakStatus, validateBreakRange } from "./breakMode";
import { canChangeRole, wouldRemoveLastOwner } from "./roles";
import {
  deletionView,
  isFinalApproval,
  memberVote,
  type DeletionRequestDto,
} from "./deletion";

const CODE = "cmabc123def456ghi789jkl0m";

test("extractJoinCode reads bare codes and trims them", () => {
  assert.equal(extractJoinCode(CODE), CODE);
  assert.equal(extractJoinCode(`  ${CODE}\n`), CODE);
  assert.equal(extractJoinCode(`"${CODE}".`), CODE);
});

test("extractJoinCode reads web and app links", () => {
  assert.equal(extractJoinCode(`https://wohnly.app/join?code=${CODE}`), CODE);
  assert.equal(extractJoinCode(`wohnly://join?code=${CODE}`), CODE);
  assert.equal(extractJoinCode(`https://wohnly.app/join?ref=x&code=${CODE}&utm=y`), CODE);
  assert.equal(extractJoinCode(`/join?code=${encodeURIComponent(CODE)}`), CODE);
});

test("extractJoinCode reads the whole share message", () => {
  const message = `Join my household on Wohnly! Use code: ${CODE}\n\nhttps://wohnly.app/join?code=${CODE}`;
  assert.equal(extractJoinCode(message), CODE);
  assert.equal(extractJoinCode(`Share this invite code: ${CODE}`), CODE);
});

test("extractJoinCode normalises case and line breaks in cuid codes", () => {
  assert.equal(extractJoinCode(CODE.toUpperCase()), CODE);
  assert.equal(extractJoinCode(`${CODE.slice(0, 10)}\n${CODE.slice(10)}`), CODE);
});

test("extractJoinCode accepts router params and rejects junk", () => {
  assert.equal(extractJoinCode([CODE, "other"]), CODE);
  assert.equal(extractJoinCode(undefined), null);
  assert.equal(extractJoinCode(""), null);
  assert.equal(extractJoinCode("   "), null);
  assert.equal(extractJoinCode("https://wohnly.app/join?code="), null);
  assert.equal(extractJoinCode("abc"), null);
  assert.equal(extractJoinCode("hello there friend"), null);
});

test("validateBreakRange requires both dates and an end on or after the start", () => {
  const now = new Date(2026, 11, 5, 12, 0);
  assert.deepEqual(validateBreakRange(undefined, new Date(2026, 11, 9), now), {
    ok: false,
    error: "missingDates",
  });
  assert.deepEqual(
    validateBreakRange(new Date(2026, 11, 10), new Date(2026, 11, 9), now),
    { ok: false, error: "endBeforeStart" },
  );
  assert.deepEqual(
    validateBreakRange(new Date(2026, 11, 1), new Date(2026, 11, 4), now),
    { ok: false, error: "endInPast" },
  );
});

test("validateBreakRange covers whole local days", () => {
  const now = new Date(2026, 11, 5, 12, 0);
  const result = validateBreakRange(new Date(2026, 11, 5, 18), new Date(2026, 11, 5, 9), now);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(new Date(result.start).getTime(), new Date(2026, 11, 5, 0, 0, 0, 0).getTime());
  assert.equal(new Date(result.end).getTime(), new Date(2026, 11, 5, 23, 59, 59, 999).getTime());
});

test("breakStatus derives off, active and scheduled from the dates", () => {
  const now = new Date(2026, 11, 5, 12);
  assert.equal(breakStatus(null, now).kind, "off");
  const iso = (d: Date) => d.toISOString();
  assert.equal(
    breakStatus({ start: iso(new Date(2026, 11, 1)), end: iso(new Date(2026, 11, 9)), active: true }, now).kind,
    "active",
  );
  assert.equal(
    breakStatus({ start: iso(new Date(2026, 11, 8)), end: iso(new Date(2026, 11, 9)), active: false }, now).kind,
    "scheduled",
  );
  assert.equal(
    breakStatus({ start: iso(new Date(2026, 11, 1)), end: iso(new Date(2026, 11, 2)), active: true }, now).kind,
    "off",
  );
  assert.equal(breakStatus({ start: iso(new Date(2026, 11, 1)), end: null, active: true }, now).kind, "active");
});

test("canChangeRole lets only owners change other members", () => {
  const owner = { id: "a", role: "OWNER", isCurrentUser: true };
  const member = { id: "b", role: "MEMBER" };
  assert.equal(canChangeRole(owner, member), true);
  assert.equal(canChangeRole(owner, owner), false);
  assert.equal(canChangeRole({ id: "b", role: "MEMBER", isCurrentUser: true }, { id: "a", role: "OWNER" }), false);
  assert.equal(canChangeRole(undefined, member), false);
});

test("wouldRemoveLastOwner blocks demoting the only owner", () => {
  const members = [
    { id: "a", role: "OWNER" },
    { id: "b", role: "MEMBER" },
  ];
  assert.equal(wouldRemoveLastOwner(members, "a", "MEMBER"), true);
  assert.equal(wouldRemoveLastOwner(members, "b", "OWNER"), false);
  assert.equal(wouldRemoveLastOwner([...members, { id: "c", role: "OWNER" }], "a", "MEMBER"), false);
});

function request(overrides: Partial<DeletionRequestDto> = {}): DeletionRequestDto {
  return {
    id: "req",
    householdId: "h",
    requestedBy: "user-a",
    createdAt: new Date(2026, 11, 5).toISOString(),
    expiresAt: new Date(2026, 11, 12).toISOString(),
    approvals: [{ memberId: "m-a", approved: true, member: { id: "m-a", userId: "user-a" } }],
    totalMembers: 3,
    approvalCount: 1,
    rejectionCount: 0,
    pendingCount: 2,
    ...overrides,
  };
}

test("deletionView tells requester and voters apart", () => {
  const now = new Date(2026, 11, 6);
  assert.equal(deletionView(null, { memberId: "m-a", userId: "user-a" }, now).kind, "none");
  const mine = deletionView(request(), { memberId: "m-a", userId: "user-a" }, now);
  assert.equal(mine.kind, "waitingOnOthers");
  if (mine.kind === "waitingOnOthers") {
    assert.equal(mine.isRequester, true);
    assert.equal(mine.approved, 1);
    assert.equal(mine.total, 3);
  }
  assert.equal(deletionView(request(), { memberId: "m-b", userId: "user-b" }, now).kind, "needsMyVote");
  const voted = request({
    approvals: [...request().approvals, { memberId: "m-b", approved: true }],
    approvalCount: 2,
  });
  assert.equal(deletionView(voted, { memberId: "m-b", userId: "user-b" }, now).kind, "waitingOnOthers");
});

test("deletionView reports expired requests", () => {
  const later = new Date(2026, 11, 20);
  assert.equal(deletionView(request(), { memberId: "m-b", userId: "user-b" }, later).kind, "expired");
});

test("memberVote and isFinalApproval follow the approvals", () => {
  const r = request({
    approvals: [...request().approvals, { memberId: "m-c", approved: false }],
  });
  assert.equal(memberVote(r, "m-a"), "approved");
  assert.equal(memberVote(r, "m-b"), "waiting");
  assert.equal(memberVote(r, "m-c"), "rejected");
  assert.equal(isFinalApproval(request()), false);
  assert.equal(isFinalApproval(request({ approvalCount: 2 })), true);
});

test("the introduction shows steps first, tips to new joiners and nothing to long-time members", () => {
  const now = Date.UTC(2027, 0, 20);
  const joined = (days: number) => new Date(now - days * 24 * 60 * 60 * 1000).toISOString();
  assert.equal(gettingStartedMode({ openSteps: 3, memberCount: 1, joinedAt: joined(0), now }), "steps");
  assert.equal(gettingStartedMode({ openSteps: 0, memberCount: 3, joinedAt: joined(1), now }), "tips");
  assert.equal(gettingStartedMode({ openSteps: 0, memberCount: 3, joinedAt: joined(90), now }), null);
  assert.equal(gettingStartedMode({ openSteps: 0, memberCount: 3, joinedAt: undefined, now }), null);
});

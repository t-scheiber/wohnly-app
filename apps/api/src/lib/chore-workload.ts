/**
 * Upcoming chore workload, balancing suggestions and swap checks.
 *
 * Everything here is pure: routes load rows, pass them in and persist the
 * result. Dates are handled as calendar days ("yyyy-MM-dd") so a turn means
 * the same day for every member, whatever the time zone of the request.
 */
import {
  addDays,
  addMonths,
  addWeeks,
  format,
  getDay,
  getDaysInMonth,
  isAfter,
  isBefore,
  setDate,
  setDay,
  startOfDay,
  startOfMonth,
} from "date-fns";

export interface WorkloadChore {
  id: string;
  frequency: string;
  dayOfWeek?: number | null;
  dayOfMonth?: number | null;
  lastCompleted?: Date | string | null;
  createdAt: Date | string;
  rotate: boolean;
  rotateIndex: number;
  effortWeight: number;
  /** Assigned member IDs in rotation order (assignment createdAt ascending). */
  assigneeIds: string[];
}

export interface WorkloadSwap {
  id: string;
  choreId: string;
  occurrenceDate: string;
  fromMemberId: string;
  toMemberId: string;
  returnChoreId?: string | null;
  returnDate?: string | null;
  requestedById: string;
  status: string;
  fulfilledAt?: Date | string | null;
  returnFulfilledAt?: Date | string | null;
}

export interface WorkloadOccurrence {
  choreId: string;
  date: string;
  /** Members doing this turn after accepted swaps. Empty when unassigned. */
  memberIds: string[];
  /** Members the schedule gives the turn to before any swap. */
  scheduledMemberIds: string[];
  /** Effort each member carries for this turn. */
  effortEach: number;
  effortWeight: number;
  swapId?: string;
  pendingSwapId?: string;
}

export interface MemberLoad {
  memberId: string;
  effort: number;
  turns: number;
}

export interface WorkloadProjection {
  from: string;
  to: string;
  occurrences: WorkloadOccurrence[];
  members: MemberLoad[];
  unassignedEffort: number;
}

export interface BalanceSuggestion {
  choreId: string;
  date: string;
  fromMemberId: string;
  toMemberId: string;
  effort: number;
  spreadBefore: number;
  spreadAfter: number;
}

export interface BreakWindow {
  start?: Date | string | null;
  end?: Date | string | null;
}

/** Statuses that still bind a turn. Declined and cancelled swaps are history. */
export const OPEN_SWAP_STATUSES = ["pending", "accepted"] as const;
export const MAX_SWAP_DAYS_AHEAD = 60;
/** Below this spread in effort points the household counts as balanced. */
export const BALANCE_THRESHOLD = 2;

export function dayKey(date: Date): string {
  return format(date, "yyyy-MM-dd");
}

/** Parse "yyyy-MM-dd" as local midnight. Returns null for anything else. */
export function parseDayKey(key: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return dayKey(date) === key ? date : null;
}

/**
 * Same schedule rules as packages/shared/src/utils/chore-schedule.ts
 * (getChoreOccurrences). The API doesn't import the shared package, so a test
 * checks that both give the same dates.
 */
export function choreOccurrences(
  chore: Pick<WorkloadChore, "frequency" | "dayOfWeek" | "dayOfMonth" | "lastCompleted" | "createdAt">,
  rangeStart: Date,
  rangeEnd: Date,
): Date[] {
  const anchor = startOfDay(chore.lastCompleted ? new Date(chore.lastCompleted) : new Date(chore.createdAt));
  const dates: Date[] = [];

  switch (chore.frequency) {
    case "daily": {
      let d = isBefore(anchor, rangeStart) ? startOfDay(rangeStart) : anchor;
      while (!isAfter(d, rangeEnd)) {
        if (!isBefore(d, rangeStart)) dates.push(d);
        d = addDays(d, 1);
      }
      break;
    }
    case "weekly": {
      const targetDay = chore.dayOfWeek ?? getDay(anchor);
      let d = setDay(startOfDay(rangeStart), targetDay, { weekStartsOn: 1 });
      if (isBefore(d, rangeStart)) d = addWeeks(d, 1);
      while (!isAfter(d, rangeEnd)) {
        dates.push(d);
        d = addWeeks(d, 1);
      }
      break;
    }
    case "biweekly": {
      const targetDay = chore.dayOfWeek ?? getDay(anchor);
      let d = setDay(anchor, targetDay, { weekStartsOn: 1 });
      if (isBefore(d, anchor)) d = addWeeks(d, 1);
      if (chore.lastCompleted && getDay(anchor) !== targetDay) {
        // Done a day or two early or late: the next turn is the chosen weekday
        // closest to two weeks later, not the one a few days from now.
        const twoWeeksOn = addDays(anchor, 14);
        const daysAhead = (targetDay - getDay(twoWeeksOn) + 7) % 7;
        d = addDays(twoWeeksOn, daysAhead > 3 ? daysAhead - 7 : daysAhead);
      }
      while (isBefore(d, rangeStart)) d = addWeeks(d, 2);
      while (!isAfter(d, rangeEnd)) {
        if (!isBefore(d, rangeStart)) dates.push(d);
        d = addWeeks(d, 2);
      }
      break;
    }
    case "monthly": {
      const target = chore.dayOfMonth ?? anchor.getDate();
      let month = startOfMonth(isBefore(anchor, rangeStart) ? rangeStart : anchor);
      while (!isAfter(month, rangeEnd)) {
        const day = setDate(month, Math.min(target, getDaysInMonth(month)));
        if (!isBefore(day, rangeStart) && !isBefore(day, anchor) && !isAfter(day, rangeEnd)) dates.push(day);
        month = addMonths(month, 1);
      }
      break;
    }
  }
  return dates;
}

function inBreak(date: Date, breakWindow?: BreakWindow | null): boolean {
  if (!breakWindow?.start) return false;
  const start = startOfDay(new Date(breakWindow.start));
  if (isBefore(date, start)) return false;
  return !breakWindow.end || !isAfter(date, new Date(breakWindow.end));
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Turns from `from` (inclusive) for `days` days. A rotating chore hands turn k
 * to assignee (rotateIndex + k); a shared chore splits its effort between all
 * assignees. Accepted swaps move single turns, even after early completions
 * moved the rotation; pending swaps only mark them.
 */
export function projectWorkload(
  chores: WorkloadChore[],
  swaps: WorkloadSwap[],
  memberIds: string[],
  options: { from: Date; days: number; breakWindow?: BreakWindow | null; ignoreSwapId?: string },
): WorkloadProjection {
  const from = startOfDay(options.from);
  const to = addDays(from, Math.max(1, options.days) - 1);
  const openSwaps = swaps.filter((s) => (OPEN_SWAP_STATUSES as readonly string[]).includes(s.status) && s.id !== options.ignoreSwapId);
  const occurrences: WorkloadOccurrence[] = [];

  for (const chore of chores) {
    const doneDay = chore.lastCompleted ? dayKey(startOfDay(new Date(chore.lastCompleted))) : null;
    let turn = 0;
    for (const date of choreOccurrences(chore, from, to)) {
      const key = dayKey(date);
      // A turn already done today, or paused by break mode, doesn't advance the rotation.
      if (key === doneDay || inBreak(date, options.breakWindow)) continue;
      const assignees = chore.assigneeIds;
      const scheduled = assignees.length === 0
        ? []
        : chore.rotate
          ? [assignees[(chore.rotateIndex + turn) % assignees.length]]
          : [...assignees];
      turn++;
      occurrences.push({
        choreId: chore.id,
        date: key,
        memberIds: scheduled,
        scheduledMemberIds: scheduled,
        effortEach: 0,
        effortWeight: chore.effortWeight,
      });
    }
  }

  const byTurn = new Map(occurrences.map((o) => [`${o.choreId}|${o.date}`, o]));
  const rotating = new Set(chores.filter((c) => c.rotate).map((c) => c.id));
  const inHousehold = new Set(memberIds);
  /**
   * An accepted, unfulfilled swap side makes `taker` responsible for this
   * turn. When `giver` is still on it, the taker replaces only the giver.
   * Early completions move a rotating chore's turns along, so the giver may no
   * longer be scheduled on the swapped day; the taker still owes the turn and
   * replaces whoever the rotation now puts there. Shared turns keep their
   * other members, a turn holds one swap, a member who has left the household
   * never gets a turn back, and a side done early no longer moves the turn.
   */
  function applyAccepted(occ: WorkloadOccurrence, swap: WorkloadSwap, giver: string, taker: string, open: boolean) {
    if (!open || !inHousehold.has(taker)) return;
    if (occ.memberIds.includes(giver)) {
      occ.memberIds = [...new Set(occ.memberIds.map((m) => (m === giver ? taker : m)))];
      occ.swapId = swap.id;
      return;
    }
    if (occ.swapId || !rotating.has(occ.choreId) || occ.memberIds.length !== 1) return;
    occ.memberIds = [taker];
    occ.swapId = swap.id;
  }

  for (const swap of openSwaps) {
    const main = byTurn.get(`${swap.choreId}|${swap.occurrenceDate}`);
    const back = swap.returnChoreId && swap.returnDate ? byTurn.get(`${swap.returnChoreId}|${swap.returnDate}`) : undefined;
    if (swap.status === "pending") {
      if (main) main.pendingSwapId = swap.id;
      if (back) back.pendingSwapId = swap.id;
      continue;
    }
    if (main) applyAccepted(main, swap, swap.fromMemberId, swap.toMemberId, !swap.fulfilledAt);
    if (back) applyAccepted(back, swap, swap.toMemberId, swap.fromMemberId, !swap.returnFulfilledAt);
  }

  const loads = new Map<string, MemberLoad>(memberIds.map((id) => [id, { memberId: id, effort: 0, turns: 0 }]));
  let unassignedEffort = 0;
  for (const occ of occurrences) {
    if (occ.memberIds.length === 0) {
      unassignedEffort += occ.effortWeight;
      continue;
    }
    occ.effortEach = round1(occ.effortWeight / occ.memberIds.length);
    for (const memberId of occ.memberIds) {
      const load = loads.get(memberId) ?? { memberId, effort: 0, turns: 0 };
      load.effort += occ.effortWeight / occ.memberIds.length;
      load.turns++;
      loads.set(memberId, load);
    }
  }

  occurrences.sort((a, b) => a.date.localeCompare(b.date) || a.choreId.localeCompare(b.choreId));
  return {
    from: dayKey(from),
    to: dayKey(to),
    occurrences,
    members: [...loads.values()].map((l) => ({ ...l, effort: round1(l.effort) })),
    unassignedEffort,
  };
}

function spread(loads: Map<string, number>): number {
  const values = [...loads.values()];
  return values.length < 2 ? 0 : Math.max(...values) - Math.min(...values);
}

/**
 * One concrete hand-off that narrows the gap between the busiest and the least
 * busy member: a turn only the busiest member has, with no swap on it yet.
 * Prefers members who are already assigned to that chore, then earlier dates.
 */
export function suggestBalance(
  projection: WorkloadProjection,
  chores: Pick<WorkloadChore, "id" | "assigneeIds">[],
  options: { todayKey: string },
): BalanceSuggestion | null {
  const loads = new Map(projection.members.map((m) => [m.memberId, m.effort]));
  const before = spread(loads);
  if (loads.size < 2 || before < BALANCE_THRESHOLD) return null;

  const ordered = [...projection.members];
  const busiest = ordered.reduce((a, b) => (b.effort > a.effort ? b : a));
  const lightest = ordered.reduce((a, b) => (b.effort < a.effort ? b : a));
  const assigned = new Map(chores.map((c) => [c.id, new Set(c.assigneeIds)]));

  let best: (BalanceSuggestion & { knows: boolean }) | null = null;
  for (const occ of projection.occurrences) {
    if (occ.date < options.todayKey || occ.swapId || occ.pendingSwapId) continue;
    if (occ.memberIds.length !== 1 || occ.memberIds[0] !== busiest.memberId) continue;
    const effort = occ.effortWeight;
    const next = new Map(loads);
    next.set(busiest.memberId, (next.get(busiest.memberId) ?? 0) - effort);
    next.set(lightest.memberId, (next.get(lightest.memberId) ?? 0) + effort);
    const after = round1(spread(next));
    if (after >= before - 0.5) continue;
    const knows = assigned.get(occ.choreId)?.has(lightest.memberId) ?? false;
    const better = !best
      || (knows && !best.knows)
      || (knows === best.knows && (after < best.spreadAfter || (after === best.spreadAfter && occ.date < best.date)));
    if (better) {
      best = {
        choreId: occ.choreId,
        date: occ.date,
        fromMemberId: busiest.memberId,
        toMemberId: lightest.memberId,
        effort,
        spreadBefore: round1(before),
        spreadAfter: after,
        knows,
      };
    }
  }
  if (!best) return null;
  const { knows: _knows, ...suggestion } = best;
  return suggestion;
}

export type SwapCheck =
  | { ok: true }
  | { ok: false; reason: "not_a_turn" | "not_their_turn" | "already_swapped" | "same_member" | "out_of_range" };

/**
 * A swap may only move a turn the giving member actually has, that no other
 * open swap touches, within the next MAX_SWAP_DAYS_AHEAD days.
 */
export function checkSwap(
  projection: WorkloadProjection,
  swap: Pick<WorkloadSwap, "choreId" | "occurrenceDate" | "fromMemberId" | "toMemberId" | "returnChoreId" | "returnDate">,
): SwapCheck {
  if (swap.fromMemberId === swap.toMemberId) return { ok: false, reason: "same_member" };
  const inRange = (key: string) => key >= projection.from && key <= projection.to;
  const find = (choreId: string, date: string) => projection.occurrences.find((o) => o.choreId === choreId && o.date === date);

  if (!inRange(swap.occurrenceDate)) return { ok: false, reason: "out_of_range" };
  const main = find(swap.choreId, swap.occurrenceDate);
  if (!main) return { ok: false, reason: "not_a_turn" };
  if (main.swapId || main.pendingSwapId) return { ok: false, reason: "already_swapped" };
  if (!main.memberIds.includes(swap.fromMemberId) || main.memberIds.includes(swap.toMemberId)) {
    return { ok: false, reason: "not_their_turn" };
  }

  if (swap.returnChoreId || swap.returnDate) {
    if (!swap.returnChoreId || !swap.returnDate) return { ok: false, reason: "not_a_turn" };
    if (!inRange(swap.returnDate)) return { ok: false, reason: "out_of_range" };
    if (swap.returnChoreId === swap.choreId && swap.returnDate === swap.occurrenceDate) return { ok: false, reason: "not_a_turn" };
    const back = find(swap.returnChoreId, swap.returnDate);
    if (!back) return { ok: false, reason: "not_a_turn" };
    if (back.swapId || back.pendingSwapId) return { ok: false, reason: "already_swapped" };
    if (!back.memberIds.includes(swap.toMemberId) || back.memberIds.includes(swap.fromMemberId)) {
      return { ok: false, reason: "not_their_turn" };
    }
  }
  return { ok: true };
}

/**
 * The accepted swap that covers the chore's current turn, if any: the earliest
 * unfulfilled one dated on or before the next scheduled turn. Completing the
 * chore fulfils exactly this swap, so the rotation then carries on as planned.
 */
export function currentSwap(
  choreId: string,
  nextTurnKey: string,
  swaps: WorkloadSwap[],
): { swap: WorkloadSwap; side: "main" | "return" } | null {
  const candidates: { swap: WorkloadSwap; side: "main" | "return"; date: string }[] = [];
  for (const swap of swaps) {
    if (swap.status !== "accepted") continue;
    if (swap.choreId === choreId && !swap.fulfilledAt && swap.occurrenceDate <= nextTurnKey) {
      candidates.push({ swap, side: "main", date: swap.occurrenceDate });
    }
    if (swap.returnChoreId === choreId && swap.returnDate && !swap.returnFulfilledAt && swap.returnDate <= nextTurnKey) {
      candidates.push({ swap, side: "return", date: swap.returnDate });
    }
  }
  candidates.sort((a, b) => a.date.localeCompare(b.date));
  return candidates[0] ? { swap: candidates[0].swap, side: candidates[0].side } : null;
}

/** First scheduled turn from today (inclusive), looking two months ahead. */
export function nextTurnKey(chore: WorkloadChore, now: Date, breakWindow?: BreakWindow | null): string {
  const projection = projectWorkload([chore], [], chore.assigneeIds, { from: now, days: 62, breakWindow });
  return projection.occurrences[0]?.date ?? dayKey(startOfDay(now));
}

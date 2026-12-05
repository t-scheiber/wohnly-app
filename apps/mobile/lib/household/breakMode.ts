/**
 * Break mode date rules. The API stores a start and an optional end instant
 * and treats the break as active while start <= now < end. The app works in
 * whole local days: the break starts at the beginning of the start day and
 * ends at the end of the end day, so a one-day break covers that day.
 */

export type BreakModeState = {
  start: string;
  end: string | null;
  active: boolean;
} | null;

export type BreakRangeResult =
  | { ok: true; start: string; end: string }
  | { ok: false; error: "missingDates" | "endBeforeStart" | "endInPast" };

export function startOfLocalDay(date: Date): Date {
  const d = new Date(date.getTime());
  d.setHours(0, 0, 0, 0);
  return d;
}

export function endOfLocalDay(date: Date): Date {
  const d = new Date(date.getTime());
  d.setHours(23, 59, 59, 999);
  return d;
}

export function validateBreakRange(
  start: Date | undefined,
  end: Date | undefined,
  now: Date = new Date(),
): BreakRangeResult {
  if (!start || !end) return { ok: false, error: "missingDates" };
  const startAt = startOfLocalDay(start);
  const endAt = endOfLocalDay(end);
  if (startOfLocalDay(end).getTime() < startAt.getTime()) {
    return { ok: false, error: "endBeforeStart" };
  }
  if (endAt.getTime() <= now.getTime()) {
    return { ok: false, error: "endInPast" };
  }
  return { ok: true, start: startAt.toISOString(), end: endAt.toISOString() };
}

export type BreakStatus =
  | { kind: "off" }
  | { kind: "active"; start: Date; end: Date | null }
  | { kind: "scheduled"; start: Date; end: Date | null };

/** Derives the status from the dates so a stale `active` flag can't lie. */
export function breakStatus(state: BreakModeState, now: Date = new Date()): BreakStatus {
  if (!state?.start) return { kind: "off" };
  const start = new Date(state.start);
  const end = state.end ? new Date(state.end) : null;
  if (end && end.getTime() <= now.getTime()) return { kind: "off" };
  if (start.getTime() > now.getTime()) return { kind: "scheduled", start, end };
  return { kind: "active", start, end };
}

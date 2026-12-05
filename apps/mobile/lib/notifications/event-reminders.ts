/**
 * Pure planning logic for event reminders delivered as local notifications.
 *
 * The API stores reminders per event (`reminders[].minutesBefore`), but the
 * server never sends reminder pushes. Each device schedules its own local
 * notifications from the events it can see. Event titles are end-to-end
 * encrypted, so only the device can show them, which is another reason to
 * schedule locally.
 *
 * No react-native or expo imports here, so node:test can cover it.
 */

/** Identifier prefix for every scheduled event reminder on this device. */
export const EVENT_REMINDER_PREFIX = "wohnly-event-reminder:";

/** iOS keeps at most 64 pending local notifications per app. Leave headroom. */
export const MAX_SCHEDULED_REMINDERS = 60;

/** All-day events have no start time, so their reminders count back from 09:00. */
export const ALL_DAY_REMINDER_HOUR = 9;

/** How far ahead the device loads events to schedule reminders. */
export const REMINDER_WINDOW_DAYS = 31;

/** Choices offered in the event form. `null` means no reminder. */
export const REMINDER_CHOICES = [null, 0, 10, 30, 60, 1440] as const;
export type ReminderChoice = number | null;

/** Upper bound accepted by the API (`reminderMinutes` max 525600). */
export const MAX_REMINDER_MINUTES = 525600;

export interface ReminderEventInput {
  id: string;
  title: string;
  startDate: string | Date;
  allDay?: boolean | null;
  reminders?: { minutesBefore: number }[] | null;
  attendees?: { memberId: string; status?: string | null }[] | null;
}

export interface PlannedReminder {
  identifier: string;
  eventId: string;
  title: string;
  minutesBefore: number;
  allDay: boolean;
  /** When the event starts (for all-day events: 09:00 local on the start day). */
  anchor: Date;
  fireAt: Date;
}

export interface PlanOptions {
  now: Date;
  /** Household member id of the signed-in user, to skip declined events. */
  currentMemberId?: string | null;
  limit?: number;
}

export function reminderIdentifier(eventId: string, minutesBefore: number): string {
  return `${EVENT_REMINDER_PREFIX}${eventId}:${minutesBefore}`;
}

export function isEventReminderIdentifier(identifier: string): boolean {
  return identifier.startsWith(EVENT_REMINDER_PREFIX);
}

/** The moment reminders count back from. */
export function reminderAnchor(event: Pick<ReminderEventInput, "startDate" | "allDay">): Date {
  const start = new Date(event.startDate);
  if (!event.allDay) return start;
  const anchor = new Date(start);
  anchor.setHours(ALL_DAY_REMINDER_HOUR, 0, 0, 0);
  return anchor;
}

/**
 * Returns the reminders this device should have scheduled, soonest first.
 * Skips past reminders, invalid dates, and events the user declined.
 */
export function planEventReminders(
  events: readonly ReminderEventInput[],
  { now, currentMemberId, limit = MAX_SCHEDULED_REMINDERS }: PlanOptions,
): PlannedReminder[] {
  const planned: PlannedReminder[] = [];
  const seen = new Set<string>();

  for (const event of events) {
    if (!event.reminders?.length) continue;
    if (
      currentMemberId &&
      event.attendees?.some(
        (a) => a.memberId === currentMemberId && a.status === "declined",
      )
    ) {
      continue;
    }

    const anchor = reminderAnchor(event);
    if (Number.isNaN(anchor.getTime())) continue;

    for (const { minutesBefore } of event.reminders) {
      if (
        !Number.isInteger(minutesBefore) ||
        minutesBefore < 0 ||
        minutesBefore > MAX_REMINDER_MINUTES
      ) {
        continue;
      }
      const identifier = reminderIdentifier(event.id, minutesBefore);
      if (seen.has(identifier)) continue;
      seen.add(identifier);

      const fireAt = new Date(anchor.getTime() - minutesBefore * 60_000);
      if (fireAt.getTime() <= now.getTime()) continue;

      planned.push({
        identifier,
        eventId: event.id,
        title: event.title,
        minutesBefore,
        allDay: !!event.allDay,
        anchor,
        fireAt,
      });
    }
  }

  planned.sort(
    (a, b) =>
      a.fireAt.getTime() - b.fireAt.getTime() ||
      a.identifier.localeCompare(b.identifier),
  );
  return planned.slice(0, Math.max(0, limit));
}

function isSameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/** Which body text a reminder needs. The hook turns this into localized copy. */
export type ReminderBodyKind =
  | "startsNow"
  | "startsToday"
  | "startsLater"
  | "allDayToday"
  | "allDayLater";

export function reminderBodyKind(reminder: Pick<PlannedReminder, "allDay" | "anchor" | "fireAt" | "minutesBefore">): ReminderBodyKind {
  const sameDay = isSameLocalDay(reminder.anchor, reminder.fireAt);
  if (reminder.allDay) return sameDay ? "allDayToday" : "allDayLater";
  if (reminder.minutesBefore === 0) return "startsNow";
  return sameDay ? "startsToday" : "startsLater";
}

/** Changes when anything visible about the notification changes. */
export function reminderSignature(
  reminder: Pick<PlannedReminder, "fireAt" | "title">,
  body: string,
): string {
  return `${reminder.fireAt.getTime()}|${reminder.title}|${body}`;
}

export interface ScheduledReminderRef {
  identifier: string;
  signature?: string | null;
}

/**
 * Compares what is scheduled with what should be. Only touches identifiers
 * with the event-reminder prefix, so other local notifications survive.
 */
export function diffScheduledReminders(
  scheduled: readonly ScheduledReminderRef[],
  desired: readonly { identifier: string; signature: string }[],
): { cancel: string[]; schedule: string[] } {
  const desiredById = new Map(desired.map((d) => [d.identifier, d.signature]));
  const keep = new Set<string>();
  const cancel: string[] = [];

  for (const s of scheduled) {
    if (!isEventReminderIdentifier(s.identifier)) continue;
    const want = desiredById.get(s.identifier);
    if (want !== undefined && want === s.signature && !keep.has(s.identifier)) {
      keep.add(s.identifier);
    } else {
      cancel.push(s.identifier);
    }
  }

  const schedule = desired
    .map((d) => d.identifier)
    .filter((id) => !keep.has(id));
  return { cancel, schedule };
}

/**
 * Date range for loading events that matter to this device: from the start
 * of today (local) for REMINDER_WINDOW_DAYS days. Stable for a whole day, so
 * React Query keeps one cache entry.
 */
export function upcomingEventsWindow(now: Date): { startDate: string; endDate: string } {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + REMINDER_WINDOW_DAYS);
  return { startDate: start.toISOString(), endDate: end.toISOString() };
}

/** The single reminder value the form shows for an event, or null for none. */
export function initialReminderChoice(
  reminders: readonly { minutesBefore: number }[] | null | undefined,
): ReminderChoice {
  if (!reminders?.length) return null;
  return Math.min(...reminders.map((r) => r.minutesBefore));
}

/** Choices to show, including an unusual value set by another client. */
export function reminderChoicesFor(current: ReminderChoice): ReminderChoice[] {
  const base: ReminderChoice[] = [...REMINDER_CHOICES];
  if (current !== null && !base.includes(current)) {
    const withCurrent = [...base, current].filter((c): c is number => c !== null);
    withCurrent.sort((a, b) => a - b);
    return [null, ...withCurrent];
  }
  return base;
}

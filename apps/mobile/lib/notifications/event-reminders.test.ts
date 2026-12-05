/// <reference types="node" />
import assert from "node:assert/strict";
import test from "node:test";
import {
  EVENT_REMINDER_PREFIX,
  diffScheduledReminders,
  initialReminderChoice,
  planEventReminders,
  reminderAnchor,
  reminderBodyKind,
  reminderChoicesFor,
  reminderIdentifier,
  reminderSignature,
  upcomingEventsWindow,
} from "./event-reminders";

// Local-time constructors keep these tests independent of the machine's TZ.
const now = new Date(2026, 11, 5, 12, 0);

test("schedules future reminders soonest first with stable ids", () => {
  const plan = planEventReminders(
    [
      { id: "b", title: "Dinner", startDate: new Date(2026, 11, 6, 19, 0), reminders: [{ minutesBefore: 60 }] },
      { id: "a", title: "Dentist", startDate: new Date(2026, 11, 5, 15, 0), reminders: [{ minutesBefore: 30 }, { minutesBefore: 0 }] },
    ],
    { now },
  );
  assert.deepEqual(
    plan.map((r) => [r.identifier, r.fireAt.getTime()]),
    [
      ["wohnly-event-reminder:a:30", new Date(2026, 11, 5, 14, 30).getTime()],
      ["wohnly-event-reminder:a:0", new Date(2026, 11, 5, 15, 0).getTime()],
      ["wohnly-event-reminder:b:60", new Date(2026, 11, 6, 18, 0).getTime()],
    ],
  );
  assert.equal(plan[0].title, "Dentist");
});

test("skips past reminders, events without reminders and invalid data", () => {
  const plan = planEventReminders(
    [
      { id: "past", title: "x", startDate: new Date(2026, 11, 5, 12, 20), reminders: [{ minutesBefore: 30 }] },
      { id: "none", title: "x", startDate: new Date(2026, 11, 7), reminders: [] },
      { id: "bad-date", title: "x", startDate: "not a date", reminders: [{ minutesBefore: 10 }] },
      { id: "bad-minutes", title: "x", startDate: new Date(2026, 11, 7), reminders: [{ minutesBefore: -5 }, { minutesBefore: 1.5 }] },
      { id: "dupe", title: "x", startDate: new Date(2026, 11, 7, 10), reminders: [{ minutesBefore: 10 }, { minutesBefore: 10 }] },
    ],
    { now },
  );
  assert.deepEqual(plan.map((r) => r.identifier), [reminderIdentifier("dupe", 10)]);
});

test("skips events the current member declined", () => {
  const event = {
    id: "e",
    title: "Party",
    startDate: new Date(2026, 11, 8, 20),
    reminders: [{ minutesBefore: 60 }],
    attendees: [{ memberId: "m1", status: "declined" }, { memberId: "m2", status: "accepted" }],
  };
  assert.equal(planEventReminders([event], { now, currentMemberId: "m1" }).length, 0);
  assert.equal(planEventReminders([event], { now, currentMemberId: "m2" }).length, 1);
});

test("all-day events count back from 09:00 on the start day", () => {
  const event = { id: "d", title: "Birthday", startDate: new Date(2026, 11, 10, 0, 0), allDay: true, reminders: [{ minutesBefore: 1440 }, { minutesBefore: 0 }] };
  assert.equal(reminderAnchor(event).getTime(), new Date(2026, 11, 10, 9, 0).getTime());
  const plan = planEventReminders([event], { now });
  assert.deepEqual(
    plan.map((r) => r.fireAt.getTime()),
    [new Date(2026, 11, 9, 9, 0).getTime(), new Date(2026, 11, 10, 9, 0).getTime()],
  );
  assert.deepEqual(plan.map(reminderBodyKind), ["allDayLater", "allDayToday"]);
});

test("body kind follows the event start", () => {
  const base = { allDay: false, anchor: new Date(2026, 11, 6, 9, 0) };
  assert.equal(reminderBodyKind({ ...base, minutesBefore: 0, fireAt: base.anchor }), "startsNow");
  assert.equal(reminderBodyKind({ ...base, minutesBefore: 30, fireAt: new Date(2026, 11, 6, 8, 30) }), "startsToday");
  assert.equal(reminderBodyKind({ ...base, minutesBefore: 1440, fireAt: new Date(2026, 11, 5, 9, 0) }), "startsLater");
});

test("caps the plan so iOS does not drop notifications", () => {
  const events = Array.from({ length: 80 }, (_, i) => ({
    id: `e${String(i).padStart(2, "0")}`,
    title: "x",
    startDate: new Date(2026, 11, 6, 0, i),
    reminders: [{ minutesBefore: 0 }],
  }));
  const plan = planEventReminders(events, { now });
  assert.equal(plan.length, 60);
  assert.equal(plan[59].eventId, "e59");
  assert.equal(planEventReminders(events, { now, limit: 5 }).length, 5);
});

test("diff keeps unchanged reminders, replaces changed ones and leaves other notifications alone", () => {
  const scheduled = [
    { identifier: `${EVENT_REMINDER_PREFIX}keep:10`, signature: "s1" },
    { identifier: `${EVENT_REMINDER_PREFIX}moved:10`, signature: "old" },
    { identifier: `${EVENT_REMINDER_PREFIX}deleted:10`, signature: "s3" },
    { identifier: "some-other-notification", signature: null },
  ];
  const desired = [
    { identifier: `${EVENT_REMINDER_PREFIX}keep:10`, signature: "s1" },
    { identifier: `${EVENT_REMINDER_PREFIX}moved:10`, signature: "new" },
    { identifier: `${EVENT_REMINDER_PREFIX}added:0`, signature: "s4" },
  ];
  assert.deepEqual(diffScheduledReminders(scheduled, desired), {
    cancel: [`${EVENT_REMINDER_PREFIX}moved:10`, `${EVENT_REMINDER_PREFIX}deleted:10`],
    schedule: [`${EVENT_REMINDER_PREFIX}moved:10`, `${EVENT_REMINDER_PREFIX}added:0`],
  });
  assert.deepEqual(diffScheduledReminders(scheduled, []).cancel.length, 3);
});

test("signature changes with time, title or body", () => {
  const r = { fireAt: new Date(2026, 11, 6, 9), title: "A" };
  const s = reminderSignature(r, "Starts at 09:30");
  assert.equal(s, reminderSignature({ ...r }, "Starts at 09:30"));
  assert.notEqual(s, reminderSignature({ ...r, title: "B" }, "Starts at 09:30"));
  assert.notEqual(s, reminderSignature({ ...r, fireAt: new Date(2026, 11, 6, 10) }, "Starts at 09:30"));
  assert.notEqual(s, reminderSignature(r, "Beginnt um 09:30"));
});

test("event window starts at local midnight and is stable through the day", () => {
  const morning = upcomingEventsWindow(new Date(2026, 11, 5, 7, 15));
  const evening = upcomingEventsWindow(new Date(2026, 11, 5, 23, 59));
  assert.deepEqual(morning, evening);
  assert.equal(new Date(morning.startDate).getTime(), new Date(2026, 11, 5).getTime());
  assert.equal(new Date(morning.endDate).getTime(), new Date(2027, 0, 5).getTime());
});

test("form choice reads the shortest saved reminder and keeps unusual values", () => {
  assert.equal(initialReminderChoice(undefined), null);
  assert.equal(initialReminderChoice([]), null);
  assert.equal(initialReminderChoice([{ minutesBefore: 60 }, { minutesBefore: 10 }]), 10);
  assert.deepEqual(reminderChoicesFor(null), [null, 0, 10, 30, 60, 1440]);
  assert.deepEqual(reminderChoicesFor(30), [null, 0, 10, 30, 60, 1440]);
  assert.deepEqual(reminderChoicesFor(120), [null, 0, 10, 30, 60, 120, 1440]);
});

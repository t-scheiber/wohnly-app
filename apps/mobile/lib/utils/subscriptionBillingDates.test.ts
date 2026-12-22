/// <reference types="node" />
import assert from "node:assert/strict";
import test from "node:test";
import { format } from "date-fns";
import { getSubscriptionBillingDates } from "@wohnly/shared";

const days = (dates: Date[]) => dates.map((d) => format(d, "yyyy-MM-dd"));

// The calendar (useCalendarData) marks bill days with this function, one month at a time.
test("bi-weekly subscriptions bill every 14 days from the billing date", () => {
  const sub = { billingDate: "2026-11-03T00:00:00", frequency: "biweekly", active: true };
  assert.deepEqual(
    days(getSubscriptionBillingDates(sub, new Date(2026, 11, 1), new Date(2026, 11, 31, 23, 59))),
    ["2026-12-01", "2026-12-15", "2026-12-29"],
  );
  assert.deepEqual(
    days(getSubscriptionBillingDates(sub, new Date(2027, 0, 1), new Date(2027, 0, 31, 23, 59))),
    ["2027-01-12", "2027-01-26"],
  );
});

test("bi-weekly bills before the first billing date are not shown", () => {
  const sub = { billingDate: "2026-12-20T00:00:00", frequency: "biweekly", active: true };
  assert.deepEqual(days(getSubscriptionBillingDates(sub, new Date(2026, 11, 1), new Date(2026, 11, 31, 23, 59))), ["2026-12-20"]);
});

test("inactive or undated subscriptions have no bill days", () => {
  const range = [new Date(2026, 11, 1), new Date(2026, 11, 31)] as const;
  assert.deepEqual(getSubscriptionBillingDates({ billingDate: "2026-12-01", frequency: "biweekly", active: false }, ...range), []);
  assert.deepEqual(getSubscriptionBillingDates({ billingDate: null, frequency: "biweekly", active: true }, ...range), []);
});

test("a bill on the 31st goes back to the 31st after a short month", () => {
  const sub = { billingDate: "2026-12-31T00:00:00", frequency: "monthly", active: true };
  assert.deepEqual(
    days(getSubscriptionBillingDates(sub, new Date(2027, 0, 1), new Date(2027, 4, 31, 23, 59))),
    ["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30", "2027-05-31"],
  );
});

/// <reference types="node" />
import assert from "node:assert/strict";
import test from "node:test";
import { formatLongDate, fromInputValue, toInputValue } from "./date";

const base = new Date(2026, 11, 22, 9, 5);

test("dates follow the app language", () => {
  assert.equal(formatLongDate(base, "en"), "December 22, 2026");
  assert.equal(formatLongDate(base, "fr"), "22 décembre 2026");
});

test("a date input round-trips and keeps the time of day", () => {
  assert.equal(toInputValue(base, false), "2026-12-22");
  assert.equal(toInputValue(base, true), "2026-12-22T09:05");
  assert.equal(toInputValue(undefined, true), "");
  assert.deepEqual(fromInputValue("2027-01-31", base), new Date(2027, 0, 31, 9, 5));
  assert.deepEqual(fromInputValue("2027-01-31T18:30", base), new Date(2027, 0, 31, 18, 30));
});

test("a half-typed date is not a date yet", () => {
  for (const text of ["", "0002-01-31", "0202-01-31", "2027-02-31"]) assert.equal(fromInputValue(text, base), null);
});

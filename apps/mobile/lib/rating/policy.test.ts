import { test } from "node:test";
import assert from "node:assert/strict";
import { ratingUrl, recordDone, shouldRequestReview, type RatingHistory } from "./policy";

const DAY = 24 * 60 * 60 * 1000;
const START = Date.UTC(2027, 0, 1);

test("a rating is offered only where the build came from a public store page", () => {
  assert.match(ratingUrl({ os: "ios" })!, /apps\.apple\.com.*write-review/);
  assert.match(ratingUrl({ os: "web", channel: "mac_app_store", hostOs: "macos" })!, /apps\.apple\.com/);
  assert.match(ratingUrl({ os: "web", channel: "direct", hostOs: "windows" })!, /apps\.microsoft\.com/);
  assert.match(ratingUrl({ os: "web", channel: "microsoft_store", hostOs: "windows" })!, /apps\.microsoft\.com/);
  assert.equal(ratingUrl({ os: "web", channel: "direct", hostOs: "macos" }), null);
  assert.equal(ratingUrl({ os: "web" }), null);
  assert.equal(ratingUrl({ os: "android", androidIsPublic: false }), null);
  assert.match(ratingUrl({ os: "android", androidIsPublic: true })!, /app\.wohnly/);
});

test("the store prompt waits for ten finished things and a week of use", () => {
  let history: RatingHistory | null = null;
  for (let i = 0; i < 9; i++) history = recordDone(history, START);
  assert.equal(shouldRequestReview(history!, "1.8.0", START + 30 * DAY), false);
  history = recordDone(history, START + DAY);
  assert.equal(history.firstDoneAt, START);
  assert.equal(shouldRequestReview(history, "1.8.0", START + 6 * DAY), false);
  assert.equal(shouldRequestReview(history, "1.8.0", START + 7 * DAY), true);
});

test("nobody is asked twice for one version or within four months", () => {
  const asked: RatingHistory = { done: 50, firstDoneAt: START, askedAt: START + 10 * DAY, askedVersion: "1.8.0" };
  assert.equal(shouldRequestReview(asked, "1.8.0", START + 400 * DAY), false);
  assert.equal(shouldRequestReview(asked, "1.9.0", START + 100 * DAY), false);
  assert.equal(shouldRequestReview(asked, "1.9.0", START + 130 * DAY), true);
});

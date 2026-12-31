import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { checkGuidePrivacy } from "../../scripts/check-guide-privacy.mjs";

const policy = readFileSync(new URL("../../app/privacy-policy.tsx", import.meta.url), "utf8");

test("the packaged privacy route contains the public guide notice with Google ads off", () => {
  checkGuidePrivacy(policy, undefined);
  checkGuidePrivacy(policy, "false");
  assert.throws(() => checkGuidePrivacy(policy, "true"), /before enabling Google ads/);
});

test("reject a changed disclosure, wrong date or duplicate notice", () => {
  assert.throws(() => checkGuidePrivacy(policy.replace("session and billing records", "session"), "false"),
    /exactly one/);
  assert.throws(() => checkGuidePrivacy(policy.replace("2026-12-31", "2026-12-30"), "false"),
    /policy date/);
  assert.throws(() => checkGuidePrivacy(policy + policy, "false"), /exactly one/);
});

test("reject a stale AdSense claim even alongside the current notice", () => {
  const stale = "Google AdSense: shows ads in some of the public guides on wohnly.app";
  assert.throws(() => checkGuidePrivacy(policy + stale, "false"), /Outdated/);
});

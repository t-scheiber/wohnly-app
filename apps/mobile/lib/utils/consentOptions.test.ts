/// <reference types="node" />
import assert from "node:assert/strict";
import test from "node:test";
import config from "../../app.json";
import { consentRequestOptions } from "./consentOptions";

test("store builds use the real location", () => {
  assert.deepEqual(consentRequestOptions(false, 1), {});
});

test("QA builds force the EEA debug geography", () => {
  assert.deepEqual(consentRequestOptions(true, 1), { debugGeography: 1 });
});

test("QA builds without the enum fall back to the real location", () => {
  assert.deepEqual(consentRequestOptions(true, undefined), {});
});

test("AdMob measurement waits for the consent and free-account check on both platforms", () => {
  const plugin = config.expo.plugins.find(
    (entry) => Array.isArray(entry) && entry[0] === "react-native-google-mobile-ads",
  );
  assert.ok(Array.isArray(plugin));
  const options = plugin[1];
  assert.ok(typeof options === "object" && "delayAppMeasurementInit" in options);
  assert.equal(options.delayAppMeasurementInit, true);
});

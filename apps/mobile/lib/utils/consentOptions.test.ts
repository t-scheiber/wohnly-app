/// <reference types="node" />
import assert from "node:assert/strict";
import test from "node:test";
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

import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveAccess } from "./access";

test("only confirmed free accounts on ad-supported platforms can request an ad", () => {
  for (const other of [true, false, undefined]) {
    assert.equal(resolveAccess(true, other, true).isPro, true);
    assert.equal(resolveAccess(other, true, true).isPro, true);
    assert.equal(resolveAccess(undefined, other, true).canShowAds, false);
    assert.equal(resolveAccess(other, undefined, true).canShowAds, false);
    assert.equal(resolveAccess(true, other, true).canShowAds, false);
    assert.equal(resolveAccess(other, true, true).canShowAds, false);
  }
  assert.equal(resolveAccess(false, false, false).canShowAds, false);
  assert.deepEqual(resolveAccess(false, false, true), { isPro: false, canShowAds: true });
});

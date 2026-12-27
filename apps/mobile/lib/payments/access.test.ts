import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveAccess } from "./access";

for (const platform of ["native", "web", "desktop"] as const) {
  test(`${platform} never offers a second purchase or requests ads for paid or unknown accounts`, () => {
    for (const other of [true, false, undefined]) {
      const paid = { isPro: true, canShowAds: false, canUpgrade: false };
      assert.deepEqual(resolveAccess(true, other, platform), paid);
      assert.deepEqual(resolveAccess(other, true, platform), paid);
      const unknown = { ...paid, isPro: other === true };
      assert.deepEqual(resolveAccess(undefined, other, platform), unknown);
      assert.deepEqual(resolveAccess(other, undefined, platform), unknown);
    }
  });
}

test("only native shows banners, and desktop is restore-only", () => {
  assert.deepEqual(resolveAccess(false, false, "native"), { isPro: false, canShowAds: true, canUpgrade: true });
  assert.deepEqual(resolveAccess(false, false, "web"), { isPro: false, canShowAds: false, canUpgrade: true });
  assert.deepEqual(resolveAccess(false, false, "desktop"), { isPro: false, canShowAds: false, canUpgrade: false });
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { demoBannerUnit } from "./bannerUnit";

const ios = "ca-app-pub-3940256099942544/2435281174";
const android = "ca-app-pub-3940256099942544/9214589741";

test("demo builds require the exact SDK adaptive unit for the current platform", () => {
  for (const [platform, expected, other] of [["ios", ios, android], ["android", android, ios]]) {
    assert.equal(demoBannerUnit(platform, expected), expected);
    for (const invalid of [other, undefined, null, "", "ca-app-pub-0000000000000000/1111111111"]) {
      assert.equal(demoBannerUnit(platform, invalid), undefined);
    }
  }
});

test("web and unknown platforms never receive a banner unit", () => {
  for (const platform of ["web", "windows", "unknown"]) {
    assert.equal(demoBannerUnit(platform, android), undefined);
  }
});

test("Metro keeps QA, default store and overridden store banners in separate caches", () => {
  const path = require.resolve("../../metro.config.js");
  const config = (qa: string, unit: string) => {
    process.env.EXPO_PUBLIC_ADMOB_QA = qa;
    process.env.EXPO_PUBLIC_ADMOB_BANNER_IOS = unit;
    delete require.cache[path];
    return require(path).cacheVersion;
  };
  const env = { ...process.env };
  try {
    const store = config("false", "unit-1");
    assert.notEqual(config("true", "unit-1"), store);
    assert.notEqual(config("false", "unit-2"), store);
    assert.equal(config("false", "unit-1"), store);
  } finally {
    for (const key of ["EXPO_PUBLIC_ADMOB_QA", "EXPO_PUBLIC_ADMOB_BANNER_IOS"]) {
      if (env[key] === undefined) delete process.env[key];
      else process.env[key] = env[key];
    }
    delete require.cache[path];
  }
});

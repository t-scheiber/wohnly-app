import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { isLifetimeProduct, LIFETIME_SKU } from "./lifetime";

const lifetime = {
  identifier: "wohnly_pro_lifetime",
  price: 6.99,
  priceString: "6,99 €",
  productCategory: "NON_SUBSCRIPTION",
  subscriptionPeriod: null,
};

test("only the one-time Pro item with an actual store price can be sold", () => {
  assert.equal(isLifetimeProduct(lifetime), true);
  assert.equal(isLifetimeProduct(null), false);
  for (const change of [
    { identifier: "another_lifetime" }, { productCategory: "SUBSCRIPTION" },
    { productCategory: null }, { subscriptionPeriod: "P1Y" }, { priceString: " " },
    { price: 0 }, { price: Number.NaN },
  ]) assert.equal(isLifetimeProduct({ ...lifetime, ...change }), false);
});

test("both production builds use the lifetime SKU", () => {
  const eas = JSON.parse(readFileSync(resolve(__dirname, "../../eas.json"), "utf8"));
  for (const os of ["IOS", "ANDROID"]) {
    assert.equal(eas.build.production.env[`EXPO_PUBLIC_REVENUECAT_${os}_PRODUCT_ID`], LIFETIME_SKU);
  }
});

test("default desktop permissions allow legacy ownership and restore only", () => {
  const path = resolve(__dirname, "../../../desktop/tauri/capabilities/default.json");
  const permissions: string[] = JSON.parse(readFileSync(path, "utf8")).permissions;
  assert.deepEqual(permissions.filter((key) => key.startsWith("iap:")).sort(), [
    "iap:allow-get-product-status", "iap:allow-restore-purchases",
  ]);
});

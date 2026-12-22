import { test } from "node:test";
import assert from "node:assert/strict";
import { isPurchaseCancelled, StoreUnavailableError, withStoreTimeout } from "./store-request";

test("a store that never answers is given up on", async () => {
  await assert.rejects(withStoreTimeout(new Promise(() => {}), 10), StoreUnavailableError);
});

test("answers and errors from the store pass through", async () => {
  assert.equal(await withStoreTimeout(Promise.resolve("5,99"), 1000), "5,99");
  await assert.rejects(withStoreTimeout(Promise.reject(new Error("offline")), 1000), /offline/);
});

test("only a purchase the user cancelled counts as cancelled", () => {
  assert.equal(isPurchaseCancelled({ userCancelled: true, message: "x" }), true);
  assert.equal(isPurchaseCancelled("Purchase cancelled by user"), true);
  assert.equal(isPurchaseCancelled(new Error("Purchase was canceled by the user")), true);
  assert.equal(isPurchaseCancelled(new Error("Purchase was not completed")), true);
  assert.equal(isPurchaseCancelled({ userCancelled: false }), false);
  assert.equal(isPurchaseCancelled(new Error("The network request was cancelled")), false);
  assert.equal(isPurchaseCancelled(undefined), false);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { confirmStripeAccess } from "./stripe-return";

const free = { pro: false, plan: "free", provider: null } as const;
const paid = { pro: true, plan: "lifetime", provider: "stripe" } as const;

test("the return URL cannot announce Pro before the webhook grants it", async () => {
  const { signal } = new AbortController();
  const results = [free, free, paid];
  assert.equal(await confirmStripeAccess(async () => results.shift()!, signal, [0, 0, 0]), true);
  assert.equal(results.length, 0);
  assert.equal(await confirmStripeAccess(async () => free, signal, [0]), false);
  assert.equal(await confirmStripeAccess(async () => ({ ...paid, provider: "revenuecat" }), signal, [0]), false);
  assert.equal(await confirmStripeAccess(async () => { throw new Error("offline"); }, signal, [0]), false);
});

test("a late response after sign-out cannot announce Pro to another user", async () => {
  const controller = new AbortController();
  const confirmed = await confirmStripeAccess(async () => {
    controller.abort();
    return paid;
  }, controller.signal, [0]);
  assert.equal(confirmed, false);
});

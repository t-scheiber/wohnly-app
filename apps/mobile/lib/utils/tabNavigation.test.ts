/// <reference types="node" />
import assert from "node:assert/strict";
import test from "node:test";
import { openInTab, tabRootFor } from "./tabNavigation";

test("child screens map to their tab root", () => {
  assert.equal(tabRootFor("/(app)/(lists)/todos"), "/(app)/(lists)");
  assert.equal(tabRootFor("/(app)/(lists)/chores"), "/(app)/(lists)");
  assert.equal(tabRootFor("/(app)/(more)/help"), "/(app)/(more)");
});

test("tab roots and query-only links have no separate root", () => {
  assert.equal(tabRootFor("/(app)/(finances)"), null);
  assert.equal(tabRootFor("/(app)/(finances)?tab=subscriptions"), null);
  assert.equal(tabRootFor("/(app)/(events)"), null);
});

test("openInTab opens the list before the child screen", () => {
  const calls: string[] = [];
  const router = {
    navigate: (href: string) => calls.push(`navigate ${href}`),
    push: (href: string) => calls.push(`push ${href}`),
  };
  openInTab(router, "/(app)/(lists)/shopping", (fn) => fn());
  assert.deepEqual(calls, ["navigate /(app)/(lists)", "push /(app)/(lists)/shopping"]);

  calls.length = 0;
  openInTab(router, "/(app)/(finances)", () => assert.fail("tab roots open directly"));
  assert.deepEqual(calls, ["push /(app)/(finances)"]);
});

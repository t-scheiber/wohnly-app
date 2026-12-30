import assert from "node:assert/strict";
import { test, mock } from "node:test";
import { calculateMemberBalance } from "../../../packages/shared/src/utils/splits.js";

test("a recurring bill nobody has paid yet leaves the balances at what settle-up says", async (t) => {
  const members = ["1", "2"].map((n) => ({ id: `m${n}`, userId: `u${n}`, displayName: `Name ${n}`, email: null, role: "MEMBER", joinedAt: new Date(0), user: { name: null } }));
  const half = [{ memberId: "m1", amount: 10 }, { memberId: "m2", amount: 10 }];
  const globals = globalThis as { prisma?: unknown };
  const previous = globals.prisma;
  globals.prisma = {
    householdMember: {
      findFirst: async () => ({ ...members[0], householdId: "h1", household: { name: "Flat", baseCurrency: "EUR" } }),
      findMany: async () => members,
    },
    expense: { findMany: async () => [{ paidById: "u1", amount: 20, currency: "EUR", splits: half }] },
    subscription: { findMany: async () => [{ currency: "EUR", amount: 1200, splits: [{ memberId: "m1", amount: 600 }, { memberId: "m2", amount: 600 }] }] },
    expenseCredit: { findMany: async () => [] },
  };
  t.after(() => {
    mock.restoreAll();
    if (previous === undefined) delete globals.prisma;
    else globals.prisma = previous;
  });
  const { auth } = await import("../src/auth.js");
  mock.method(auth.api, "getSession", async () => ({ response: { user: { id: "u1", email: "u1@test.invalid", name: "u1" } }, headers: new Headers() }) as any);
  const { default: app } = await import("../src/routes/members.js");

  const response = await app.request("/balances");
  assert.equal(response.status, 200);
  const { members: balances } = await response.json();
  assert.deepEqual(balances.map((m: any) => m.totalBalance), [10, -10]);
  assert.deepEqual(balances.map((m: any) => m.subscriptions.owed), [600, 600]);

  const shared = calculateMemberBalance("m2", [{ paidById: "m1", amount: 20, splits: half }], [{ splits: [{ memberId: "m2", amount: 600 }] }]);
  assert.deepEqual([shared.totalBalance, shared.subscriptionsOwed], [-10, 600]);
});

import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { Expo, type ExpoPushMessage } from "expo-server-sdk";

const user = (id: string, lang = "en", preferences: object | null = null) => ({ id, lang, preferences });

/** Swaps in a fake database and push service, and returns what was sent. */
function fake(t: TestContext, tables: Record<string, unknown>, users: ReturnType<typeof user>[]) {
  const globals = globalThis as { prisma?: unknown };
  const previous = globals.prisma;
  const sent: ExpoPushMessage[] = [];
  const logs: { userId: string; type: string }[] = [];
  globals.prisma = {
    user: { findMany: async ({ where }: any) => users.filter((u) => where.id.in.includes(u.id)) },
    pushToken: { findMany: async ({ where }: any) => [{ token: `ExpoPushToken[${where.userId}]` }] },
    notificationLog: {
      create: async ({ data }: any) => { logs.push({ userId: data.userId, type: data.type }); },
      findMany: async ({ where }: any) => logs.filter((l) => l.type === where.type),
    },
    ...tables,
  };
  t.after(() => {
    if (previous === undefined) delete globals.prisma;
    else globals.prisma = previous;
  });
  t.mock.method(Expo.prototype, "sendPushNotificationsAsync", async (chunk: ExpoPushMessage[]) => {
    sent.push(...chunk);
    return chunk.map((_, i) => ({ status: "ok", id: `ticket-${i}` }));
  });
  return { sent, logs };
}

const member = (n: number) => ({ id: `m${n}`, userId: `u${n}`, displayName: `Name ${n}`, email: null, user: { name: `Name ${n}` } });

test("alerts reach the people concerned, once, and never name what it is about", async (t) => {
  const today = new Date("2026-12-30T15:00:00Z");
  const chore = (id: string, extra: object) => ({
    id, frequency: "daily", dayOfWeek: null, dayOfMonth: null, lastCompleted: null, createdAt: new Date("2026-12-01T10:00:00Z"),
    rotate: false, rotateIndex: 0, effortWeight: 2, assignments: [], ...extra,
  });
  const assigned = (...ids: string[]) => ids.map((memberId, i) => ({ id: `a${i}`, memberId, createdAt: new Date(i) }));
  const { sent, logs } = fake(t, {
    householdMember: { findMany: async () => [1, 2, 3, 4, 5].map(member) },
    household: { findMany: async () => [{ id: "h1" }], findUnique: async () => ({ breakModeStart: null, breakModeEnd: null }) },
    choreSwap: { findMany: async () => [] },
    chore: { findMany: async () => [
      chore("shared", { assignments: assigned("m1", "m2", "m5") }),
      chore("rotating", { rotate: true, rotateIndex: 1, assignments: assigned("m1", "m2") }),
      chore("done", { lastCompleted: today, assignments: assigned("m3") }),
      chore("later", { frequency: "weekly", dayOfWeek: 5, assignments: assigned("m4") }),
    ] },
  }, [
    user("u1"),
    user("u2", "de"),
    user("u3", "en", { pushEnabled: true, expenseAlerts: true, choreReminders: true }),
    user("u4", "en", { pushEnabled: true, expenseAlerts: false, choreReminders: true }),
    user("u5", "en", { pushEnabled: false, expenseAlerts: true, choreReminders: true }),
  ]);
  const { alertExpenseAdded, sendChoreReminders } = await import("../src/lib/household-alerts.js");

  // u1 enters what u3 paid. u4 switched expense alerts off and u5 all pushes.
  await alertExpenseAdded({
    id: "e1", householdId: "h1", paidById: "u3",
    splits: ["m1", "m2", "m4", "m5"].map((memberId) => ({ memberId })),
  }, "u1");
  assert.deepEqual(sent.map((m) => m.to), ["ExpoPushToken[u2]", "ExpoPushToken[u3]"]);
  assert.match(sent[0].body!, /^Name 1 hat eine Ausgabe/);
  assert.match(sent[1].body!, /^Name 1 added an expense/);
  assert.equal(sent[0].channelId, undefined, "Android drops pushes for a channel the app never created");

  // A Wednesday: the Friday chore and the finished one stay quiet.
  sent.length = 0;
  assert.equal(await sendChoreReminders(today), 2);
  assert.deepEqual(sent.map((m) => [m.to, m.body]), [
    ["ExpoPushToken[u1]", "You still have a chore to do today."],
    ["ExpoPushToken[u2]", "Heute stehen noch 2 Aufgaben an."],
  ]);
  assert.deepEqual(logs.filter((l) => l.type === "chore_due").map((l) => l.userId), ["u1", "u2"]);

  // A restart in the same afternoon must not remind anyone again.
  assert.equal(await sendChoreReminders(today), 0);
  assert.equal(sent.length, 2);
});

import { test } from "node:test";
import { inspect } from "node:util";
import assert from "node:assert/strict";
import { Expo, type ExpoPushMessage } from "expo-server-sdk";

test("push delivery keeps the message in the request and out of diagnostics", async (t) => {
  const valid = "ExpoPushToken[fixture-device]";
  const invalid = "invalid-fixture-token";
  const userId = "fixture-user";
  const payload = {
    title: "fixture-title",
    body: "fixture-body",
    channelId: "access_request",
    data: { requestId: "fixture-request", householdId: "fixture-household" },
  };
  const writes: unknown[] = [];
  const warnings: unknown[][] = [];
  const removed: string[] = [];
  const messages: ExpoPushMessage[] = [];
  const globals = globalThis as { prisma?: unknown };
  const previous = globals.prisma;
  let lookupFails = false;
  globals.prisma = {
    user: { findUniqueOrThrow: async () => ({ name: "fixture-name" }) },
    household: { findUniqueOrThrow: async () => ({ name: "fixture-household" }) },
    householdMember: { findMany: async () => [{ userId }] },
    pushToken: {
      findMany: async () => {
        if (lookupFails) throw new Error("fixture-lookup-error");
        return [{ token: invalid }, { token: valid }];
      },
      delete: async ({ where }: { where: { token: string } }) => removed.push(where.token),
    },
    notificationLog: {
      create: async ({ data }: { data: unknown }) => { writes.push(data); },
    },
  };
  t.after(() => {
    if (previous === undefined) delete globals.prisma;
    else globals.prisma = previous;
  });
  t.mock.method(console, "warn", (...args: unknown[]) => warnings.push(args));
  t.mock.method(console, "error", (...args: unknown[]) => warnings.push(args));
  t.mock.method(Expo.prototype, "sendPushNotificationsAsync", async (chunk: ExpoPushMessage[]) => {
    messages.push(...chunk);
    if (messages.length === 1) return [{ status: "ok", id: "fixture-ticket" }];
    if (messages.length === 2) return [{ status: "error", details: { error: "DeviceNotRegistered" } }];
    throw new Error("fixture-provider-error " + valid);
  });

  const { sendPushNotification } = await import("../src/lib/push.js");
  for (const sent of [1, 0, 0]) {
    assert.deepEqual(await sendPushNotification(userId, payload), { sent, failed: 1 - sent });
  }
  assert.equal(messages.length, 3);
  for (const message of messages) {
    assert.equal(message.to, valid);
    assert.equal(message.title, payload.title);
    assert.equal(message.body, payload.body);
    assert.deepEqual(message.data, payload.data);
  }
  assert.deepEqual(removed, [valid]);
  assert.deepEqual(writes, [true, false, false].map(delivered => ({
    userId, type: payload.channelId, title: "", body: "", delivered,
  })));

  lookupFails = true;
  const { sendAccessRequestPush } = await import("../src/lib/access-push.js");
  await sendAccessRequestPush({
    kind: "HOUSEHOLD_JOIN",
    requestId: "fixture-request",
    householdId: "fixture-household",
    requesterUserId: "fixture-requester",
    requesterDeviceName: null,
  });
  assert.doesNotMatch(inspect(warnings, { depth: null }), /fixture/);
});

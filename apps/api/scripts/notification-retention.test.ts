import assert from "node:assert/strict";
import { test } from "node:test";

const hour = 60 * 60 * 1000;

test("notification retention starts immediately, skips overlapping sweeps and retries safely", async (t) => {
  const now = Date.parse("2026-04-04T12:00:00Z");
  t.mock.timers.enable({ apis: ["Date", "setInterval"], now });
  const calls: unknown[] = [];
  const first = Promise.withResolvers<{ count: number }>();
  const globals = globalThis as { prisma?: unknown };
  const previous = globals.prisma;
  globals.prisma = {
    notificationLog: {
      deleteMany: async (args: unknown) => {
        calls.push(args);
        if (calls.length === 1) return first.promise;
        if (calls.length === 2) throw new Error("sensitive fixture");
        return { count: 0 };
      },
    },
  };
  t.after(() => {
    if (previous === undefined) delete globals.prisma;
    else globals.prisma = previous;
  });
  const messages: unknown[][] = [];
  t.mock.method(console, "info", (...args: unknown[]) => messages.push(args));
  t.mock.method(console, "error", (...args: unknown[]) => messages.push(args));

  const { startNotificationLogCleanup } = await import("../src/cron/notification-logs.js");
  const timer = startNotificationLogCleanup();
  t.after(() => clearInterval(timer));
  const settled = () => new Promise<void>(resolve => setImmediate(resolve));
  const filter = (hours: number) => ({
    where: { sentAt: { lt: new Date(now + (hours - 30 * 24) * hour) } },
  });
  assert.deepEqual(calls, [filter(0)]);
  t.mock.timers.tick(hour);
  assert.equal(calls.length, 1);
  first.resolve({ count: 2 });
  await settled();
  t.mock.timers.tick(hour);
  await settled();
  t.mock.timers.tick(hour);
  await settled();
  assert.deepEqual(calls, [filter(0), filter(2), filter(3)]);
  assert.deepEqual(messages, [
    ["Notification logs expired:", 2],
    ["Notification log cleanup failed"],
    ["Notification logs expired:", 0],
  ]);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { createStoreMonitor } from "./store-monitor";

function setup() {
  const values: (boolean | undefined)[] = [];
  const reads: { resolve: (value: boolean) => void; reject: (error: Error) => void }[] = [];
  const monitor = createStoreMonitor<boolean>(
    () => new Promise((resolve, reject) => reads.push({ resolve, reject })),
    value => values.push(value),
    value => value,
  );
  return { monitor, reads, values };
}

test("a purchase or refund overrides an earlier pending store read", async () => {
  const { monitor, reads, values } = setup();
  const startup = monitor.refresh();
  monitor.receive(true);
  reads[0].resolve(false);
  await startup;
  const resume = monitor.refresh();
  monitor.receive(false);
  reads[1].resolve(true);
  await resume;
  assert.deepEqual(values, [true, false]);
});

test("only the latest read applies, and no store callbacks survive sign-out", async () => {
  const { monitor, reads, values } = setup();
  const first = monitor.refresh();
  const second = monitor.refresh();
  reads[1].resolve(true);
  reads[0].resolve(false);
  await Promise.all([first, second]);
  const last = monitor.refresh();
  monitor.dispose();
  reads[2].reject(new Error("offline"));
  await last;
  monitor.receive(false);
  await monitor.refresh();
  assert.equal(reads.length, 3);
  assert.deepEqual(values, [true]);
});

test("offline refresh preserves Pro, but a free account needs a new check", async () => {
  const { monitor, reads, values } = setup();
  monitor.receive(true);
  const offline = monitor.refresh();
  reads[0].reject(new Error("offline"));
  await offline;
  const refund = monitor.refresh();
  reads[1].resolve(false);
  await refund;
  const failed = monitor.refresh();
  reads[2].reject(new Error("offline"));
  await failed;
  assert.deepEqual(values, [true, false, undefined]);
});

/// <reference types="node" />
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import {
  WIDGET_APP_GROUP,
  WIDGET_KEYS,
  buildWidgetStrings,
  toCalendarWidgetEvents,
  toShoppingWidgetItems,
  toTodoWidgetItems,
} from "./widget-payload";

const swiftPath = [
  resolve(process.cwd(), "apps/mobile/targets/widget/index.swift"),
  resolve(process.cwd(), "targets/widget/index.swift"),
].find((p) => existsSync(p));
assert.ok(swiftPath, "targets/widget/index.swift not found");
const swift = readFileSync(swiftPath, "utf8");

type SwiftField = { type: string; optional: boolean };

/** Reads `let name: Type` fields of a Swift struct. */
function swiftStruct(name: string): Record<string, SwiftField> {
  const match = new RegExp(`struct ${name}:[^{]*\\{([\\s\\S]*?)\\n\\}`).exec(swift);
  assert.ok(match, `struct ${name} not found in index.swift`);
  const fields: Record<string, SwiftField> = {};
  for (const m of match[1].matchAll(/^\s*let (\w+): (\w+)(\?)?/gm)) {
    fields[m[1]] = { type: m[2], optional: !!m[3] };
  }
  return fields;
}

/** Asserts a JS value decodes with Swift's JSONDecoder for the struct. */
function assertDecodes(value: Record<string, unknown>, structName: string) {
  const fields = swiftStruct(structName);
  for (const [key, field] of Object.entries(fields)) {
    if (!(key in value) || value[key] === undefined) {
      assert.ok(field.optional, `${structName}.${key} is required but missing`);
      continue;
    }
    const jsType = typeof value[key];
    const expected = field.type === "Bool" ? "boolean" : field.type === "String" ? "string" : field.type;
    assert.equal(jsType, expected, `${structName}.${key} must be ${field.type}`);
  }
  for (const key of Object.keys(value)) {
    assert.ok(key in fields, `${structName} has no field ${key}`);
  }
}

test("Swift reads the same App Group and keys", () => {
  assert.match(swift, new RegExp(`appGroup = "${WIDGET_APP_GROUP.replace(/\./g, "\\.")}"`));
  for (const key of Object.values(WIDGET_KEYS)) {
    assert.match(swift, new RegExp(`forKey: "${key}"`));
  }
});

test("todo payload matches TodoItem and lists open todos by due date", () => {
  const items = toTodoWidgetItems([
    { id: "1", title: "Done", completed: true },
    { id: "2", title: "No date, old", completed: false, createdAt: "2026-01-01T00:00:00Z" },
    { id: "3", title: "Due later", completed: false, dueDate: "2026-12-20T00:00:00Z" },
    { id: "4", title: "Due soon", completed: false, dueDate: "2026-12-06T00:00:00Z", description: "secret" } as never,
    { id: "5", title: "No date, new", completed: false, createdAt: "2026-06-01T00:00:00Z" },
  ]);
  assert.deepEqual(items.map((i) => i.id), ["4", "3", "5", "2"]);
  assert.deepEqual(items[0], { id: "4", title: "Due soon", completed: false });
  items.forEach((i) => assertDecodes({ ...i }, "TodoItem"));
});

test("shopping payload matches ShoppingItem and omits empty quantities", () => {
  const items = toShoppingWidgetItems([
    { id: "a", name: "Milk", quantity: "1L", checked: true },
    { id: "b", name: "Bread", quantity: null, checked: false },
    { id: "c", name: "Eggs", quantity: "  ", checked: false },
  ]);
  assert.deepEqual(items, [
    { id: "b", name: "Bread", checked: false },
    { id: "c", name: "Eggs", checked: false },
    { id: "a", name: "Milk", quantity: "1L", checked: true },
  ]);
  items.forEach((i) => assertDecodes({ ...i }, "ShoppingItem"));
  assert.equal(JSON.stringify(items[0]).includes("quantity"), false);
});

test("calendar payload matches CalendarEvent and keeps what is left of today", () => {
  const now = new Date(2026, 11, 5, 12, 0);
  const events = toCalendarWidgetEvents(
    [
      { id: "ended", title: "Breakfast", startDate: new Date(2026, 11, 5, 8), endDate: new Date(2026, 11, 5, 9) },
      { id: "running", title: "Workshop", startDate: new Date(2026, 11, 5, 11), endDate: new Date(2026, 11, 5, 13) },
      { id: "later", title: "Dinner", startDate: new Date(2026, 11, 5, 19, 30) },
      { id: "tomorrow", title: "Trip", startDate: new Date(2026, 11, 6, 9) },
      { id: "allday", title: "Birthday", startDate: new Date(2026, 11, 5), allDay: true },
      { id: "multi", title: "Holiday", startDate: new Date(2026, 11, 3, 10), endDate: new Date(2026, 11, 7, 10) },
      { id: "no-end-past", title: "Call", startDate: new Date(2026, 11, 5, 10) },
    ],
    {
      now,
      formatTime: (d) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`,
      allDayLabel: "All day",
    },
  );
  assert.deepEqual(events, [
    { id: "multi", title: "Holiday", time: "All day" },
    { id: "allday", title: "Birthday", time: "All day" },
    { id: "running", title: "Workshop", time: "11:00" },
    { id: "later", title: "Dinner", time: "19:30" },
  ]);
  events.forEach((e) => assertDecodes({ ...e }, "CalendarEvent"));
});

test("strings payload matches WidgetStrings and keeps the count placeholder", () => {
  const strings = buildWidgetStrings((key, options) =>
    options?.count !== undefined ? `${options.count} ${key}` : key,
  );
  assertDecodes({ ...strings }, "WidgetStrings");
  assert.equal(Object.keys(strings).length, Object.keys(swiftStruct("WidgetStrings")).length);
  assert.match(strings.itemsLeft, /__COUNT__/);
  assert.match(strings.moreItems, /__COUNT__/);
});

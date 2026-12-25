import assert from "node:assert/strict";
import { test } from "node:test";
import { simplifyDebts } from "../../../../packages/shared/src/utils/debt-simplification";
import { buildRota } from "./chore-rota";
import { splitByWeight, splitRent } from "./rent";

const cents = (values: number[]) => values.reduce((sum, v) => sum + Math.round(v * 100), 0);

// The numbers printed in site/pages/how-to-split-rent.html.
const people = [
  { room: 20, income: 2800 },
  { room: 14, income: 2100 },
  { room: 11, income: 1400 },
];

test("rent guide example matches the calculator", () => {
  assert.deepEqual(splitRent(1500, 30, people, "equal"), [500, 500, 500]);
  assert.deepEqual(splitRent(1500, 30, people, "room"), [600, 480, 420]);
  assert.deepEqual(splitRent(1500, 30, people, "income"), [666.67, 500, 333.33]);
  assert.deepEqual(splitRent(1500, 30, people, "blend"), [633.33, 490, 376.67]);
});

test("shares always add up to the amount", () => {
  assert.deepEqual(splitByWeight(100, [1, 1, 1]), [33.34, 33.33, 33.33]);
  for (const amount of [0.01, 0.02, 999.99, 1234.56]) {
    assert.equal(cents(splitByWeight(amount, [3, 7, 11, 2])), Math.round(amount * 100));
  }
});

test("a method without data gives no result instead of NaN", () => {
  const empty = [{ room: 0, income: 0 }, { room: 0, income: 0 }];
  assert.equal(splitRent(900, 0, empty, "room"), null);
  assert.equal(splitRent(900, 0, empty, "income"), null);
  assert.equal(splitRent(0, 0, people, "equal"), null);
});

// The numbers printed in site/pages/how-to-settle-shared-expenses.html.
test("settle-up guide example needs two payments", () => {
  const result = simplifyDebts([
    { memberId: "Ana", balance: 50 },
    { memberId: "Ben", balance: -10 },
    { memberId: "Cleo", balance: -40 },
  ]);
  assert.deepEqual(result, [
    { from: "Cleo", to: "Ana", amount: 40 },
    { from: "Ben", to: "Ana", amount: 10 },
  ]);
});

test("rota shares points and skips chores that are not due", () => {
  const chores = [
    { name: "Bathroom", effort: 4, everyWeeks: 1 as const },
    { name: "Kitchen", effort: 3, everyWeeks: 1 as const },
    { name: "Vacuuming", effort: 2, everyWeeks: 1 as const },
    { name: "Bins", effort: 1, everyWeeks: 1 as const },
    { name: "Windows", effort: 5, everyWeeks: 4 as const },
  ];
  const { weeks, points } = buildRota(3, chores, 8);
  assert.equal(weeks.length, 8);
  assert.deepEqual(weeks.map((w) => w[4] !== null), [true, false, false, false, true, false, false, false]);
  assert.equal(points.reduce((a, b) => a + b, 0), 8 * 10 + 2 * 5);
  assert.ok(Math.max(...points) - Math.min(...points) <= 5);
  // Nobody is stuck with the bathroom.
  assert.equal(new Set(weeks.map((w) => w[0])).size, 3);
});

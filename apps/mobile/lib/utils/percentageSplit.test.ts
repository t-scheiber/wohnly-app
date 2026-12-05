/// <reference types="node" />
import assert from "node:assert/strict";
import test from "node:test";
import {
  evenPercentages,
  formatPercent,
  parsePercentHundredths,
  percentageSplitsPayload,
  percentagesFromAmounts,
  previewPercentAmounts,
  validatePercentages,
} from "./percentageSplit";

test("parses percentages with dot or comma and rounds to 2 decimals", () => {
  assert.equal(parsePercentHundredths("50"), 5000);
  assert.equal(parsePercentHundredths("33,33"), 3333);
  assert.equal(parsePercentHundredths(" 12.5 "), 1250);
  assert.equal(parsePercentHundredths("33.335"), 3334);
  assert.equal(parsePercentHundredths(""), 0);
});

test("rejects values that are not a percentage from 0 to 100", () => {
  for (const bad of ["abc", "-5", "100.01", "1e2", ".", "5%", "1.2.3"]) {
    assert.equal(parsePercentHundredths(bad), null, bad);
  }
});

test("validation passes only when the total is exactly 100", () => {
  assert.deepEqual(validatePercentages(["50", "50"]), { ok: true, totalHundredths: 10000 });
  assert.deepEqual(validatePercentages(["33.34", "33.33", "33.33"]), { ok: true, totalHundredths: 10000 });
  assert.deepEqual(validatePercentages(["60", "30"]), { ok: false, reason: "total", totalHundredths: 9000 });
  assert.deepEqual(validatePercentages(["70", "40"]), { ok: false, reason: "total", totalHundredths: 11000 });
  assert.equal(validatePercentages(["50", "x"]).ok, false);
  assert.equal((validatePercentages(["50", "x"]) as { reason: string }).reason, "invalid");
  // Float noise must not break the check: 0.1 + 0.2 style sums.
  assert.equal(validatePercentages(["0.1", "0.2", "99.7"]).ok, true);
});

test("even split always adds up to 100%", () => {
  for (let n = 1; n <= 12; n++) {
    const parts = evenPercentages(n);
    assert.equal(parts.length, n);
    assert.equal(parts.reduce((s, p) => s + p, 0), 10000, `n=${n}`);
  }
  assert.deepEqual(evenPercentages(3), [3334, 3333, 3333]);
  assert.deepEqual(evenPercentages(0), []);
});

test("stored amounts convert back to percentages that add up to 100%", () => {
  assert.deepEqual(percentagesFromAmounts([60, 40]), [6000, 4000]);
  const thirds = percentagesFromAmounts([3.34, 3.33, 3.33]);
  assert.equal(thirds.reduce((s, p) => s + p, 0), 10000);
  assert.deepEqual(percentagesFromAmounts([0, 0]), [5000, 5000]);
  assert.deepEqual(percentagesFromAmounts([25, 0, 75]), [2500, 0, 7500]);
});

test("amount preview keeps the exact total, like the API", () => {
  const preview = previewPercentAmounts(10, [
    { memberId: "a", hundredths: 3334 },
    { memberId: "b", hundredths: 3333 },
    { memberId: "c", hundredths: 3333 },
  ]);
  assert.equal([...preview.values()].reduce((s, c) => s + c, 0), 1000);
  assert.equal(preview.get("a"), 334);
  assert.equal(previewPercentAmounts(0, [{ memberId: "a", hundredths: 10000 }]).size, 0);
});

test("payload sends numbers and drops people at 0%", () => {
  assert.deepEqual(
    percentageSplitsPayload([
      { memberId: "a", input: "62,5" },
      { memberId: "b", input: "37.5" },
      { memberId: "c", input: "" },
      { memberId: "d", input: "0" },
    ]),
    [
      { memberId: "a", percentage: 62.5 },
      { memberId: "b", percentage: 37.5 },
    ],
  );
});

test("percent formatting drops needless zeros", () => {
  assert.equal(formatPercent(10000), "100");
  assert.equal(formatPercent(3333), "33.33");
  assert.equal(formatPercent(3330), "33.3");
});

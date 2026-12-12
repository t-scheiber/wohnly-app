import assert from "node:assert/strict";
import { test } from "node:test";
import {
  allocateCents,
  billSplitFromSaved,
  checkBillSplit,
  defaultPayloadFromPercents,
  expenseFormFromDefault,
  initialBillSplit,
  parseCents,
  refundPreview,
} from "./savedSplit";

const preview = (m: Map<string, number>) => Object.fromEntries(m);

test("60/40 rent: preview and payload follow the percentages, and a new rent previews 750/500", () => {
  const state = { mode: "percentage" as const, rows: [{ memberId: "a", included: true, input: "60" }, { memberId: "b", included: true, input: "40" }] };
  const check = checkBillSplit(state, 120000);
  assert.equal(check.ok, true);
  assert.deepEqual(preview(check.preview), { a: 72000, b: 48000 });
  assert.deepEqual(check.ok && check.payload, { splitType: "percentage", splits: [{ memberId: "a", percentage: 60 }, { memberId: "b", percentage: 40 }] });
  assert.deepEqual(preview(checkBillSplit(state, 125000).preview), { a: 75000, b: 50000 });
});

test("split checks report what is wrong", () => {
  const pct = checkBillSplit({ mode: "percentage", rows: [{ memberId: "a", included: true, input: "60" }, { memberId: "b", included: true, input: "30" }] }, 10000);
  assert.equal(pct.ok, false);
  assert.equal(!pct.ok && pct.reason, "percentTotal");
  assert.equal(!pct.ok && pct.totalHundredths, 9000);
  const fixed = checkBillSplit({ mode: "fixed", rows: [{ memberId: "a", included: true, input: "30" }, { memberId: "b", included: true, input: "15,5" }] }, 5000);
  assert.equal(!fixed.ok && fixed.reason, "fixedTotal");
  assert.equal(!fixed.ok && fixed.differenceCents, 450);
  assert.equal(checkBillSplit({ mode: "equal", rows: [{ memberId: "a", included: false, input: "" }] }, 100).ok, false);
  assert.equal(checkBillSplit({ mode: "shares", rows: [{ memberId: "a", included: true, input: "x" }] }, 100).ok, false);
  assert.equal(parseCents("1.005"), null);
  assert.equal(parseCents("12,5"), 1250);
});

test("equal between some people and shares keep the exact total", () => {
  const eq = checkBillSplit({ mode: "equal", rows: [{ memberId: "a", included: true, input: "" }, { memberId: "b", included: false, input: "" }, { memberId: "c", included: true, input: "" }] }, 999);
  assert.deepEqual(preview(eq.preview), { a: 500, c: 499 });
  assert.deepEqual(eq.ok && eq.payload.splits, [{ memberId: "a" }, { memberId: "c" }]);
  const shares = checkBillSplit({ mode: "shares", rows: [{ memberId: "a", included: true, input: "2" }, { memberId: "b", included: true, input: "1" }] }, 1000);
  assert.deepEqual(preview(shares.preview), { a: 667, b: 333 });
  assert.deepEqual(preview(allocateCents(1000, [{ memberId: "a", weight: 1 }, { memberId: "b", weight: 1 }, { memberId: "c", weight: 1 }])), { a: 334, b: 333, c: 333 });
});

test("a saved bill reopens with its people and weights", () => {
  const state = billSplitFromSaved("percentage", [{ memberId: "a", amount: "720", percentage: "60.00" }, { memberId: "b", amount: "480", percentage: "40.00" }], ["a", "b", "c"]);
  assert.deepEqual(state.rows, [{ memberId: "a", included: true, input: "60" }, { memberId: "b", included: true, input: "40" }, { memberId: "c", included: false, input: "" }]);
  const fixed = billSplitFromSaved("fixed", [{ memberId: "a", amount: "30" }], ["a", "b"]);
  assert.deepEqual(fixed.rows.map((r) => r.input), ["30.00", ""]);
  // Legacy equal bills with no rows start with everyone
  assert.ok(billSplitFromSaved("equal", [], ["a", "b"]).rows.every((r) => r.included));
  assert.deepEqual(initialBillSplit("percentage", ["a", "b", "c"], 0).rows.map((r) => r.input), ["33.34", "33.33", "33.33"]);
});

test("the household default fills the expense form", () => {
  assert.deepEqual(expenseFormFromDefault({ splitType: "percentage", members: [{ memberId: "a", percentage: "60.00" }, { memberId: "b", percentage: "40.00" }] }, ["a", "b", "c"]), {
    mode: "percentage", percents: { a: "60", b: "40", c: "0" }, shares: {},
  });
  // Equal between only some people becomes shares
  assert.deepEqual(expenseFormFromDefault({ splitType: "equal", members: [{ memberId: "a" }] }, ["a", "b"])?.shares, { a: 1, b: 0 });
  assert.equal(expenseFormFromDefault({ splitType: "equal", members: [{ memberId: "a" }, { memberId: "b" }] }, ["a", "b"])?.mode, "equal");
  assert.equal(expenseFormFromDefault(null, ["a"]), null);
  assert.deepEqual(defaultPayloadFromPercents(["a", "b", "c"], { a: "60", b: "40", c: "" }), { splitType: "percentage", members: [{ memberId: "a", percentage: 60 }, { memberId: "b", percentage: 40 }] });
});

test("refund preview follows what is left of each share", () => {
  assert.deepEqual(preview(refundPreview(3000, [{ memberId: "a", cents: 6000 }, { memberId: "b", cents: 4000 }], "proportional")), { a: 1800, b: 1200 });
  assert.deepEqual(preview(refundPreview(2500, [], "member", "b")), { b: 2500 });
});

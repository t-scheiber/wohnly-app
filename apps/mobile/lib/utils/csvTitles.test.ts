import { test } from "node:test";
import assert from "node:assert/strict";
import { fillEncryptedTitles, parseCsv, serializeCsv } from "./csvTitles";

test("parseCsv keeps quoted commas and doubled quotes", () => {
  assert.deepEqual(parseCsv('a,"b, c","say ""hi"""\n1,2,3'), [
    ["a", "b, c", 'say "hi"'],
    ["1", "2", "3"],
  ]);
  assert.equal(serializeCsv(parseCsv('a,"b, c"')), 'a,"b, c"');
});

test("fillEncryptedTitles puts back decrypted titles and drops the ID column", () => {
  const csv = [
    "Date,Title,Category,Amount,Currency,Paid By,Split Type,Split: Ida,ID",
    "2026-12-05,[encrypted],groceries,90.00,EUR,Sam,equal,45.00,exp1",
    '2026-12-04,"Rent, December",rent,800.00,EUR,Ida,equal,400.00,exp2',
    "2026-12-03,[encrypted],other,5.00,EUR,Ida,equal,2.50,unknown",
  ].join("\n");
  const out = fillEncryptedTitles(csv, new Map([["exp1", 'Bread, "fresh"']]));
  assert.equal(
    out,
    [
      "Date,Title,Category,Amount,Currency,Paid By,Split Type,Split: Ida",
      '2026-12-05,"Bread, ""fresh""",groceries,90.00,EUR,Sam,equal,45.00',
      '2026-12-04,"Rent, December",rent,800.00,EUR,Ida,equal,400.00',
      "2026-12-03,[encrypted],other,5.00,EUR,Ida,equal,2.50",
    ].join("\n"),
  );
});

test("fillEncryptedTitles leaves text without an ID column alone", () => {
  const csv = "Date,Title\n2026-12-05,[encrypted]";
  assert.equal(fillEncryptedTitles(csv, new Map([["x", "y"]])), csv);
});

// The CSV the deployed API (git HEAD before 1.5.0) sends: it ignores `ids=1`,
// adds no ID column, quotes only titles and leaves member names unquoted.
function headApiCsv(members: string[], rows: { title: string | null; paidBy: string; splits: string[] }[]) {
  const header = ["Date", "Title", "Category", "Amount", "Currency", "Paid By", "Split Type", ...members.map((n) => `Split: ${n}`)];
  const lines = rows.map((r) => [
    "2026-12-05",
    r.title === null ? "[encrypted]" : `"${r.title.replace(/"/g, '""')}"`,
    "groceries", "90.00", "EUR", r.paidBy, "percentage", ...r.splits,
  ].join(","));
  return [header.join(","), ...lines].join("\n");
}

test("fillEncryptedTitles passes the old API's CSV through untouched", () => {
  const csv = headApiCsv(
    ["Member", "lea@example.com", "Novak, Max"],
    [
      { title: null, paidBy: "lea@example.com", splits: ["45.00", "18.00", "27.00"] },
      { title: 'Rent "Dec"', paidBy: "Member", splits: ["30.00", "30.00", "30.00"] },
    ],
  );
  // The app can't fill titles without ids, so the export keeps the old
  // "[encrypted]" placeholders instead of failing or losing rows.
  assert.equal(fillEncryptedTitles(csv, new Map([["exp1", "Groceries run"]])), csv);
});

test("fillEncryptedTitles handles an old API export with no expenses", () => {
  const csv = headApiCsv(["Ida"], []);
  assert.equal(fillEncryptedTitles(csv, new Map()), csv);
  assert.equal(fillEncryptedTitles("", new Map()), "");
});

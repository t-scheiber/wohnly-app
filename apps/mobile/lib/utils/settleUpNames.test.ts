import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  currentMemberId,
  memberNameMap,
  settlementText,
  settlementTitle,
  withSettlementNames,
} from "./settleUpNames";

const members = [
  { id: "m1", isCurrentUser: true, displayName: "Max Weber", email: "max@example.com" },
  { id: "m2", nickname: "Lea", displayName: "Lea Novak", email: "lea@example.com" },
  { id: "m3", displayName: null, email: "sam@example.com" },
  { id: "m4", displayName: null, email: null },
];

/** Minimal i18next stand-in: looks the key up in a catalog, falls back to defaultValue, interpolates. */
function translator(catalog: Record<string, unknown>) {
  return (key: string, options: Record<string, unknown>) => {
    let value: unknown = catalog;
    for (const part of key.split(".")) value = (value as Record<string, unknown> | undefined)?.[part];
    const template = typeof value === "string" ? value : String(options.defaultValue);
    return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name: string) => String(options[name] ?? ""));
  };
}
const en = translator({});

test("settle-up prefers names from the members list", () => {
  const names = memberNameMap(members);
  // Old API: settle-up sends "Member" for people without a stored name.
  const [s] = withSettlementNames([{ from: "m2", to: "m1", fromName: "Member", toName: "Max Weber", amount: 5 }], names, "Member", "m1");
  assert.equal(s.fromName, "Lea");
  assert.equal(s.toName, "Max Weber");
  assert.equal(s.toIsYou, true);
  assert.equal(s.fromIsYou, false);
  assert.equal(s.amount, 5);
});

test("settle-up falls back to the server name, then to a generic label", () => {
  const names = memberNameMap(members);
  assert.equal(names.has("m4"), false);
  const out = withSettlementNames(
    [
      { from: "m3", to: "gone", fromName: "Member", toName: "old@example.com" },
      { from: "m4", to: "gone2", fromName: null, toName: "" },
    ],
    names,
    "Member",
  );
  assert.deepEqual(
    out.map((s) => [s.fromName, s.toName]),
    [["sam@example.com", "old@example.com"], ["Member", "Member"]],
  );
});

test("settle-up still renders names while the members list is loading", () => {
  const out = withSettlementNames([{ from: "m2", to: "m1", fromName: "lea@example.com", toName: "Max Weber" }], memberNameMap([]), "Member");
  assert.deepEqual([out[0].fromName, out[0].toName], ["lea@example.com", "Max Weber"]);
});

test("the stored settlement title never contains the 'You' label, in any locale", () => {
  const dir = join(__dirname, "..", "..", "i18n");
  const youId = currentMemberId(members);
  assert.equal(youId, "m1");
  const settlements = withSettlementNames(
    [
      { from: "m1", to: "m2" },
      { from: "m2", to: "m1" },
      { from: "m3", to: "m2" },
    ],
    memberNameMap(members),
    "Member",
    youId,
  );
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    const catalog = JSON.parse(readFileSync(join(dir, file), "utf8"));
    const t = translator(catalog);
    const you = t("settings.you", { defaultValue: "You" });
    for (const s of settlements) {
      const title = settlementTitle(s, t);
      assert.ok(!title.includes(you), `${file}: stored title "${title}" contains "${you}"`);
      assert.ok(title.includes(s.fromName) && title.includes(s.toName), `${file}: title "${title}" lacks real names`);
    }
  }
});

test("rows and labels use the 'you' strings when the current user pays or is paid", () => {
  const [youPay, paysYou, other] = withSettlementNames(
    [
      { from: "m1", to: "m2" },
      { from: "m2", to: "m1" },
      { from: "m3", to: "m2" },
    ],
    memberNameMap(members),
    "Member",
    "m1",
  );
  assert.equal(settlementText("line", youPay, "€5.00", en), "You pay Lea");
  assert.equal(settlementText("line", paysYou, "€5.00", en), "Lea pays you");
  assert.equal(settlementText("line", other, "€5.00", en), "sam@example.com pays Lea");
  assert.equal(settlementText("a11y", youPay, "€5.00", en), "You pay €5.00 to Lea");
  assert.equal(settlementText("a11y", paysYou, "€5.00", en), "Lea pays you €5.00");
  assert.equal(settlementText("markPaid", youPay, "€5.00", en), "Mark your payment of €5.00 to Lea as paid");
  assert.equal(settlementText("markPaid", paysYou, "€5.00", en), "Mark the payment of €5.00 from Lea to you as paid");
  assert.equal(settlementText("markPaid", other, "€5.00", en), "Mark payment of €5.00 from sam@example.com to Lea as paid");
});

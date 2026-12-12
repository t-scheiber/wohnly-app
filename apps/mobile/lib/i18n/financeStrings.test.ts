import assert from "node:assert/strict";
import { test } from "node:test";
import { FINANCE_STRINGS, withFinanceStrings } from "./financeStrings";

function flatten(value: unknown, prefix = ""): Record<string, string> {
  if (typeof value === "string") return { [prefix]: value };
  return Object.entries(value as Record<string, unknown>).reduce(
    (acc, [k, v]) => ({ ...acc, ...flatten(v, prefix ? `${prefix}.${k}` : k) }),
    {} as Record<string, string>,
  );
}
const placeholders = (s: string) => [...s.matchAll(/{{(\w+)}}/g)].map((m) => m[1]).sort();

test("every finance language has the English keys and the same placeholders", () => {
  const en = flatten(FINANCE_STRINGS.en);
  for (const [language, strings] of Object.entries(FINANCE_STRINGS)) {
    const flat = flatten(strings);
    assert.deepEqual(Object.keys(flat).sort(), Object.keys(en).sort(), language);
    for (const key of Object.keys(en)) assert.deepEqual(placeholders(flat[key]), placeholders(en[key]), `${language} ${key}`);
    for (const text of Object.values(flat)) assert.ok(!text.includes("—"), `${language} uses an em dash`);
  }
});

test("merging keeps keys that a language file already has", () => {
  const merged = withFinanceStrings({
    en: { translation: { common: { save: "Save" }, refunds: { badge: "Money back" } } },
    fr: { translation: { common: { save: "Enregistrer" } } },
  });
  const en = merged.en.translation as any;
  assert.equal(en.common.save, "Save");
  assert.equal(en.refunds.badge, "Money back");
  assert.equal(en.refunds.addTitle, "Record a refund");
  assert.equal((merged as any).de.translation.deposits.addTitle, "Pfand");
  // Languages without finance strings are left alone and fall back to English
  assert.deepEqual(merged.fr.translation, { common: { save: "Enregistrer" } });
});

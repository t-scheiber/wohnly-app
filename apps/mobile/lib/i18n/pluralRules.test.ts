import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pluralCategories, selectPlural, WohnlyPluralRules } from "./pluralRules";

const I18N = join(__dirname, "..", "..", "i18n");
const locales = readdirSync(I18N).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));
const SAMPLES = [...Array.from({ length: 2001 }, (_, i) => i), 10_000, 100_001, 1_000_000, 2_000_000, 3_000_001];

// CLDR 49 gave Vietnamese a "one" form for 0 and 1. Older ICU builds (Node 24
// ships CLDR 48) still put every number in "other". Our table follows CLDR 49,
// and vi.json has both forms, so the app is right under either data set.
const CLDR_49_LOCALES = new Set(["vi"]);
const runtimeCldr = Number.parseFloat(process.versions.cldr ?? "0");

test("whole-number plural rules match ICU for every shipped locale", () => {
  for (const locale of locales) {
    if (runtimeCldr < 49 && CLDR_49_LOCALES.has(locale)) continue;
    const icu = new Intl.PluralRules(locale);
    for (const n of SAMPLES) assert.equal(selectPlural(locale, n), icu.select(n), `${locale} ${n}`);
    assert.deepEqual([...pluralCategories(locale)].sort(), [...icu.resolvedOptions().pluralCategories].sort(), locale);
  }
});

test("the fallback class behaves like Intl.PluralRules for i18next", () => {
  const ru = new WohnlyPluralRules("ru");
  assert.deepEqual([ru.select(1), ru.select(3), ru.select(5), ru.select(21)], ["one", "few", "many", "one"]);
  assert.deepEqual(new WohnlyPluralRules("fr").select(0), "one");
  assert.ok(new WohnlyPluralRules("sl").resolvedOptions().pluralCategories.includes("two"));
  assert.throws(() => new WohnlyPluralRules("xx"));
});

test("European Portuguese treats 0 as plural, unlike the Brazilian default", () => {
  const icu = new Intl.PluralRules("pt-PT");
  for (const n of SAMPLES) assert.equal(selectPlural("pt-PT", n), icu.select(n), `pt-PT ${n}`);
  assert.deepEqual([...pluralCategories("pt-PT")].sort(), [...icu.resolvedOptions().pluralCategories].sort());
  assert.equal(new WohnlyPluralRules("pt-PT").select(0), "other");
  assert.equal(new WohnlyPluralRules("pt").select(0), "one");
});

function flat(obj: Record<string, unknown>, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object") Object.assign(out, flat(v as Record<string, unknown>, key));
    else out[key] = String(v);
  }
  return out;
}

const SUFFIX = /_(zero|one|two|few|many|other)$/;
test("every locale has exactly the plural forms its rules need, each with {{count}}", () => {
  const en = flat(JSON.parse(readFileSync(join(I18N, "en.json"), "utf8")));
  const bases = [...new Set(Object.keys(en).filter((k) => SUFFIX.test(k)).map((k) => k.replace(SUFFIX, "")))];
  assert.ok(bases.length >= 5, "expected plural keys in en.json");
  for (const locale of locales) {
    const cat = flat(JSON.parse(readFileSync(join(I18N, `${locale}.json`), "utf8")));
    const need = pluralCategories(locale);
    for (const base of bases) {
      assert.equal(cat[base], undefined, `${locale}: ${base} must only exist with plural suffixes`);
      for (const c of need) {
        const v = cat[`${base}_${c}`];
        assert.ok(v, `${locale}: missing ${base}_${c}`);
        assert.ok(v.includes("{{count}}"), `${locale}: ${base}_${c} must use {{count}}, not a fixed number`);
      }
      for (const c of ["zero", "one", "two", "few", "many", "other"]) {
        if (!need.includes(c as never)) assert.equal(cat[`${base}_${c}`], undefined, `${locale}: ${base}_${c} is never used`);
      }
    }
  }
});

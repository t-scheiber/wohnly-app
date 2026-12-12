import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CHORE_PLANNING_STRINGS, withChorePlanning } from "../../i18n/chore-planning";

const placeholders = (s: string) => [...s.matchAll(/{{(\w+)}}/g)].map((m) => m[1]).sort();
const mobileRoot = join(__dirname, "..", "..");

test("every app language has the chore planning strings with matching placeholders", () => {
  const appLanguages = readdirSync(join(mobileRoot, "i18n"))
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.replace(".json", ""))
    .sort();
  assert.deepEqual(Object.keys(CHORE_PLANNING_STRINGS).sort(), appLanguages);
  const en = CHORE_PLANNING_STRINGS.en as Record<string, string>;
  for (const [language, strings] of Object.entries(CHORE_PLANNING_STRINGS)) {
    const flat = strings as Record<string, string>;
    assert.deepEqual(Object.keys(flat).sort(), Object.keys(en).sort(), language);
    for (const key of Object.keys(en)) {
      assert.ok(flat[key].trim().length > 0, `${language} ${key} is empty`);
      assert.deepEqual(placeholders(flat[key]), placeholders(en[key]), `${language} ${key}`);
      assert.ok(!flat[key].includes("—"), `${language} ${key} uses an em dash`);
    }
  }
});

test("every chorePlanning key used in the code exists in English", () => {
  const used = new Set<string>();
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith(".test.ts")) {
        for (const m of readFileSync(path, "utf8").matchAll(/chorePlanning\.(\w+)/g)) used.add(m[1]);
      }
    }
  };
  for (const dir of ["app", "components", "lib"]) walk(join(mobileRoot, dir));
  assert.ok(used.size > 0);
  const en = CHORE_PLANNING_STRINGS.en as Record<string, string>;
  for (const key of used) assert.ok(key in en, `missing chorePlanning.${key}`);
});

test("withChorePlanning adds the strings and keeps keys a language file already has", () => {
  const merged = withChorePlanning({
    en: { translation: { common: { save: "Save" }, chorePlanning: { accept: "OK" } } },
  });
  const en = merged.en.translation as any;
  assert.equal(en.common.save, "Save");
  assert.equal(en.chorePlanning.accept, "OK");
  assert.equal(en.chorePlanning.decline, "Decline");
  assert.equal((merged as any).de.translation.chorePlanning.days7, CHORE_PLANNING_STRINGS.de.days7);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CHORE_PLANNING_STRINGS } from "../../i18n/chore-planning";

const mobileRoot = join(__dirname, "..", "..");
type Tree = { [key: string]: string | Tree };

const read = (path: string) => JSON.parse(readFileSync(join(mobileRoot, path), "utf8")) as Tree;
const has = (tree: Tree, key: string) => {
  let node: string | Tree | undefined = tree;
  for (const part of key.split(".")) {
    if (typeof node !== "object") return false;
    node = node[part];
  }
  return node !== undefined;
};

test("every text key used in the code exists in every language", () => {
  const used = new Map<string, string>();
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith(".test.ts")) {
        // t("a.b"), i18n.t("a.b") and { key: "a.b", defaultValue } tables
        const pattern = /(?:\bt\(\s*|\bkey:\s*)["']([a-z]\w*(?:\.\w+)+)["']/g;
        for (const m of readFileSync(path, "utf8").matchAll(pattern)) used.set(m[1], path);
      }
    }
  };
  for (const dir of ["app", "components", "hooks", "lib"]) walk(join(mobileRoot, dir));
  assert.ok(used.size > 500);

  const languages = readdirSync(join(mobileRoot, "i18n"))
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.replace(".json", ""));
  assert.equal(languages.length, 42);
  const planning = CHORE_PLANNING_STRINGS as unknown as Record<string, Tree>;
  for (const language of languages) {
    const main = read(`i18n/${language}.json`);
    const finance = read(`i18n/finance/${language}.json`);
    const all = [main, finance, { chorePlanning: planning[language] }];
    const missing = [...used.keys()].filter(
      (key) => !all.some((tree) => has(tree, key) || has(tree, `${key}_other`)),
    );
    assert.deepEqual(missing, [], language);
  }
});

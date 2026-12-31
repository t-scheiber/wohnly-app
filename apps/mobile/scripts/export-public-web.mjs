import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { checkGuidePrivacy } from "./check-guide-privacy.mjs";

const root = new URL("../", import.meta.url);
const check = text => checkGuidePrivacy(text, process.env.GUIDE_ADSENSE_READY);
check(readFileSync(new URL("app/privacy-policy.tsx", root), "utf8"));

const expo = createRequire(import.meta.url).resolve("expo/bin/cli");
execFileSync(process.execPath, [expo, "export", "--platform", "web", ...process.argv.slice(2)], {
  cwd: fileURLToPath(root), stdio: "inherit",
});

const dir = new URL("dist/_expo/static/js/web/", root);
const scripts = readdirSync(dir).filter(name => name.endsWith(".js"))
  .map(name => readFileSync(new URL(name, dir), "utf8")).join("\n");
check(scripts);

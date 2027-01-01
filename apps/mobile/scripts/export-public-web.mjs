import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { checkPublicPolicy, publicPolicy } from "./public-policy.cjs";
import { checkGuidePrivacy } from "./check-guide-privacy.mjs";

const root = new URL("../", import.meta.url);
const screen = readFileSync(new URL("app/privacy-policy.tsx", root), "utf8");
checkGuidePrivacy(screen, process.env.GUIDE_ADSENSE_READY);
checkPublicPolicy(publicPolicy(screen));

const expo = createRequire(import.meta.url).resolve("expo/bin/cli");
execFileSync(process.execPath, [expo, "export", "--platform", "web", ...process.argv.slice(2)], {
  cwd: fileURLToPath(root), stdio: "inherit",
  env: { ...process.env, WOHNLY_PUBLIC_SITE: "1" },
});

const dir = new URL("dist/_expo/static/js/web/", root);
const scripts = readdirSync(dir).filter(name => name.endsWith(".js"))
  .map(name => readFileSync(new URL(name, dir), "utf8")).join("\n");
checkGuidePrivacy(scripts, process.env.GUIDE_ADSENSE_READY, "2027-01-01");
checkPublicPolicy(scripts);

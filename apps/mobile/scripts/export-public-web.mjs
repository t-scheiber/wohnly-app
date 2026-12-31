// The public site has guide placements. The desktop Expo export has none.
// Generate a platform route only for this export and leave the shared policy intact.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const source = readFileSync(new URL("app/privacy-policy.tsx", root), "utf8");
const target = new URL("site/privacy.generated.tsx", root);
const previous = /Google AdSense: shows ads in some of the public guides[^<]+/g;
assert.equal(source.match(previous)?.length, 1, "Review the updated guide privacy paragraph.");
assert.equal(process.env.GUIDE_ADSENSE_READY === "true", false, "Update the public policy before enabling Google ads.");
const notice = "Google ads are off on our public guides. Google provides the consent form. To decide whether to show a promotion, we check your session and billing records while the guide is open. Only a confirmed free account can see a link to Mietfaden, a tool for checking rent changes in Austria. The link opens only when you follow it. We store a yes or no flag on your account until account deletion. Only a new web sign-up can turn it on. Signing in to an app or starting checkout turns it off permanently, even if you cancel. The guide gets no account details. These checks do not send your identity or billing records to Google or Mietfaden.";
const policy = source.replace(previous, notice).replace('const EFFECTIVE_DATE = "2026-12-30";',
  'const EFFECTIVE_DATE = "2026-12-31";');
assert.ok(policy.includes('const EFFECTIVE_DATE = "2026-12-31";'), "Review the public policy date.");
writeFileSync(target, policy, { flag: "wx" });
try {
  const expo = createRequire(import.meta.url).resolve("expo/bin/cli");
  execFileSync(process.execPath, [expo, "export", "--platform", "web", ...process.argv.slice(2)], {
    cwd: fileURLToPath(root), stdio: "inherit", env: { ...process.env, WOHNLY_PUBLIC_SITE: "1" },
  });
} finally {
  if (readFileSync(target, "utf8") === policy) unlinkSync(target);
}
const dir = new URL("dist/_expo/static/js/web/", root);
const scripts = readdirSync(dir).filter(name => name.endsWith(".js"))
  .map(name => readFileSync(new URL(name, dir), "utf8")).join("\n");
assert.ok(scripts.includes(notice), "Missing public guide disclosure in web export.");
assert.ok(!previous.test(scripts), "Outdated guide disclosure in web export.");

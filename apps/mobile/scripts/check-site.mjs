// Check the actual web export before upload. Desktop uses a different export.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

export function checkSite() {
  const dist = new URL("../dist/", import.meta.url);
  const read = (file) => readFileSync(new URL(file, dist), "utf8");

  const deletion = read("delete-account.html");
  assert.match(deletion, /<h1>Delete your Wohnly account or data<\/h1>/);
  assert.match(deletion, /href="mailto:support@wohnly\.app\?/);
  assert.match(deletion, /Keep my account and delete specific data/);
  assert.match(deletion, /href="\/sign-in"/);
  assert.doesNotMatch(deletion, /<script\b|id="root"/);
  assert.ok(read("index.html").includes('href="/delete-account"'));
  assert.ok(read("sitemap.xml").includes("<loc>https://wohnly.app/delete-account</loc>"));

  const guides = new Set([
    "how-to-split-rent.html",
    "how-to-settle-shared-expenses.html",
    "chore-rota-that-lasts.html",
    "moving-in-together-checklist.html",
  ]);
  for (const file of readdirSync(dist).filter((name) => name.endsWith(".html"))) {
    const html = read(file);
    // Keep platform claims in sync with the public download options.
    assert.doesNotMatch(html, /<meta name="description"[^>]*Android|"operatingSystem":\s*"[^"]*Android/i, file);
    if (guides.delete(file)) {
      assert.match(html, /adsbygoogle\.js\?client=ca-pub-9336334259937355/, file);
      assert.doesNotMatch(html, /<script[^>]+src="[^"]*adsbygoogle/, file);
      assert.match(html, /data-guide-ad hidden/, file);
      assert.match(html, /<meta name="referrer" content="no-referrer">/, file);
      assert.ok(html.includes(`data-google-enabled="${process.env.GUIDE_ADSENSE_READY === "true"}"`), file);
      assert.match(html, /How ads work on this guide/, file);
      assert.match(html, /CONSENT_API_READY/, file);
      assert.match(html, /rel="noopener noreferrer"/, file);
      assert.match(html, /data-ad-slot="[0-9]+"/, file);
    } else {
      assert.doesNotMatch(html, /adsbygoogle|data-ad-slot|googlesyndication\.com/, file);
    }
  }
  assert.equal(guides.size, 0, "Missing a guide");
  for (const file of ["ads.txt", "app-ads.txt"]) {
    assert.equal(read(file).trim(), "google.com, pub-9336334259937355, DIRECT, f08c47fec0942fa0", file);
  }
  console.log("Verified public deletion instructions, ad placement and seller files.");
}

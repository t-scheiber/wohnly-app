/**
 * Builds the public pages of wohnly.app from apps/mobile/site into dist.
 * Only the web deploy runs this. The desktop apps ship the plain Expo export.
 *
 * Run after `npx expo export --platform web` and `scripts/inject-adsense.mjs`.
 *
 * - index.html becomes a readable home page. In browsers that already use the
 *   app, and on every path other than "/", it starts the app instead. The
 *   server sends index.html for unknown paths, so it has to do both.
 * - Guides, tools and the about page are separate .html files, because the
 *   server can also serve them by their exact file name.
 * - /delete-account serves delete-account.html without app JavaScript.
 *   In-app navigation to the confirmation screen stays in Expo Router.
 * - app.html, privacy-policy.html, terms-of-service.html and support.html are
 *   the app without the home page, for the routing in deploy/Caddyfile.wohnly.
 */
import { checkSite } from "./check-site.mjs";
import { stripTypeScriptTypes } from "node:module";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ORIGIN = "https://wohnly.app";
const ADSENSE_CLIENT = "ca-pub-9336334259937355";
const ADSENSE_SLOT = process.env.EXPO_PUBLIC_ADSENSE_BANNER_SLOT?.trim() || "1409406277";
const GUIDE_VERSION = "1.9.0";
const UPDATED = "2026-12-25";
const GUIDE_NOTICE_UPDATED = "2026-12-31";

const guides = [
  { slug: "how-to-split-rent", title: "How to split rent fairly when the rooms aren't equal", description: "Four ways to split rent, worked out for the same three flatmates: equal, by room size, by income and halfway between." },
  { slug: "how-to-settle-shared-expenses", title: "How to settle shared expenses with fewer payments", description: "Turn a pile of receipts into one balance per person and a short list of payments, with an example to follow." },
  { slug: "chore-rota-that-lasts", title: "How to make a chore rota people still follow in March", description: "Score chores by effort, rotate the unpopular ones and agree on what happens when someone misses a turn." },
  { slug: "moving-in-together-checklist", title: "Moving in together: what to agree on in the first month", description: "Meters, deposit, shared shopping, guests and moving out. A list for one evening at the kitchen table." },
  { slug: "what-wohnly-can-read", title: "What Wohnly can and can't read about your household", description: "Which parts of Wohnly are end-to-end encrypted, which parts the server can see, and why." },
];
const tools = [
  { slug: "rent-split-calculator", title: "Rent split calculator", description: "Compare an equal rent split with one by room size, by income, or halfway between the two.", code: ["lib/site-tools/rent.ts"] },
  { slug: "settle-up-calculator", title: "Settle up calculator", description: "Enter who paid for what and get a short list of payments that clears every debt.", code: ["lib/site-tools/rent.ts", "../../packages/shared/src/utils/debt-simplification.ts"] },
  { slug: "chore-rota-generator", title: "Chore rota generator", description: "Make a printable chore rota that shares the effort evenly between flatmates or family.", code: ["lib/site-tools/chore-rota.ts"] },
];
const others = [
  { slug: "delete-account", path: "/delete-account", title: "Delete your Wohnly account or data", description: "How to delete your account or request removal of specific data, even if you cannot sign in." },
  { slug: "guides", title: "Guides and tools for sharing a home", description: "Guides on rent, shared expenses, chores and moving in together, plus three free calculators." },
  { slug: "about", title: "About Wohnly", description: "Who makes Wohnly, how it's paid for and how the guides are written." },
];

const read = (path) => readFileSync(resolve(root, path), "utf8");
const escape = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const css = read("site/site.css");

const linkList = (pages) => pages
  .map((p) => `    <li><a href="/${p.slug}.html">${escape(p.title)}</a><span>${escape(p.description)}</span></li>`)
  .join("\n");

const adUnit = `<aside class="ad" data-guide-ad hidden aria-label="Advertisement">
  <p>Advertisement</p>
  <a hidden href="https://mietfaden.thomasscheiber.com/" target="_blank" rel="noopener noreferrer"><strong>Mietfaden</strong> · Check rent changes in Austria</a>
  <template data-google-enabled="${process.env.GUIDE_ADSENSE_READY === "true"}" data-src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}">
    <ins class="adsbygoogle" style="display:block" data-ad-client="${ADSENSE_CLIENT}" data-ad-slot="${ADSENSE_SLOT}" data-ad-format="auto" data-full-width-responsive="true"></ins>
  </template>
</aside>`;

// Only the four guides containing a slot may ask about eligibility.
const guideScript = `<script type="module">
${stripTypeScriptTypes(read("lib/utils/googleConsent.ts"))}
${read("site/guide-access.js")}
${read("site/guide-ads.js")}
startGuideAds(subscribeGuideAccess, googleMode);
</script>`;

function body(slug) {
  return read(`site/pages/${slug}.html`)
    .replace("{{guideLinks}}", () => linkList(guides))
    .replace("{{toolLinks}}", () => linkList(tools))
    .replace("{{ad}}", () => adUnit);
}

const chrome = (content, wide = false) => `<a class="skip" href="#content">Skip to content</a>
<header><nav class="bar" aria-label="Main">
  <a class="brand" href="/"><img src="/favicon.ico" width="32" height="32" alt="">Wohnly</a>
  <a href="/guides.html">Guides</a>
  <a class="wide-only" href="/rent-split-calculator.html">Rent split</a>
  <a class="wide-only" href="/settle-up-calculator.html">Settle up</a>
  <a class="wide-only" href="/chore-rota-generator.html">Chore rota</a>
  <a href="/sign-in">Open app</a>
</nav></header>
<main id="content"${wide ? ' class="wide"' : ""}>
${content}
</main>
<footer><nav class="bar" aria-label="Footer">
  <a href="/about.html">About</a>
  <a href="/support">Support</a>
  <a href="/privacy-policy">Privacy policy</a>
  <a href="/delete-account">Delete account or data</a>
  <a href="/terms-of-service">Terms</a>
</nav></footer>`;

const publicPath = (p) => p.path ?? `/${p.slug}.html`;

function page(info, isGuide = false) {
  const { slug, title, description, code } = info;
  const url = ORIGIN + publicPath(info);
  let content = body(slug);
  const hasAd = content.includes("adsbygoogle");
  const updated = hasAd ? GUIDE_NOTICE_UPDATED : UPDATED;
  if (isGuide) content = content.replace("</h1>", `</h1>\n<p class="meta">Updated <time datetime="${updated}">${new Date(updated).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}</time></p>`);
  if (hasAd) content += `<details>
<summary>How ads work on this guide</summary>
<p>We only show ads when we can confirm you are signed in with a free account. We check your session and billing records while this page is open. The guide receives a yes or no answer, without your name or account details.</p>
<p>Only new accounts created on the web can qualify. We keep a yes or no flag on the account. Signing in to an app or starting checkout turns it off permanently, even if you cancel. If we cannot confirm your status, we hide ads.</p>
<p>${process.env.GUIDE_ADSENSE_READY === "true" ? "With the required consent, Google may show a non-personalized ad. If you decline or no Google ad is available, you may see a link to Mietfaden instead." : "Google ads are off on these guides. You may see a link to Mietfaden, a tool for checking rent changes in Austria."} It opens only when you follow it. <a href="/privacy-policy">Read the privacy policy</a>.</p>
<p class="meta">Wohnly guides ${GUIDE_VERSION}</p>
</details>`;
  const script = code
    ? `<script type="module">\n${[...code.map((f) => stripTypeScriptTypes(read(f)).replace(/^export /gm, "")), read("site/tools/dom.js"), read(`site/tools/${slug}.js`)].join("\n")}</script>`
    : "";
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">${hasAd ? '<meta name="referrer" content="no-referrer">' : ""}
<title>${escape(title)}${title.includes("Wohnly") ? "" : " | Wohnly"}</title>
<meta name="description" content="${escape(description)}">
<link rel="canonical" href="${url}">
<link rel="icon" href="/favicon.ico">
<link rel="apple-touch-icon" href="/assets/images/icon.png">
<meta name="theme-color" content="#6db5a8">
<meta name="google-adsense-account" content="${ADSENSE_CLIENT}">
<meta property="og:type" content="${isGuide ? "article" : "website"}">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${escape(title)}">
<meta property="og:description" content="${escape(description)}">
<meta property="og:image" content="${ORIGIN}/og-image.png">
<meta property="og:site_name" content="Wohnly">
<style>${css}</style>
${hasAd ? `<script async src="https://fundingchoicesmessages.google.com/i/${ADSENSE_CLIENT}"></script>\n` : ""}</head>
<body>
${chrome(content)}
${hasAd ? guideScript : script}
</body>
</html>
`;
}

// Decides before first paint whether this visit gets the home page or the app.
// Whoever opened the app here before goes straight to it from "/".
const HEAD_SCRIPT = `
(function () {
  var path = location.pathname, home = path === "/" || path === "/index.html";
  // Older hosts may still send the SPA fallback for extensionless URLs.
  if (path === "/delete-account" || path === "/delete-account/") {
    location.replace("/delete-account.html");
    return;
  }
  // Released apps link to /privacy.
  if (path === "/privacy") { location.replace("/privacy-policy"); return; }
  var isPublic = /^\\/(privacy-policy|terms-of-service|support)\\/?$/.test(path);
  var used = false;
  try {
    if (!home && !isPublic) localStorage.setItem("wohnly_app_opened", "1");
    used = !!(localStorage.getItem("wohnly_app_opened") || localStorage.getItem("wohnly_device_fingerprint"));
  } catch (e) {}
  var returning = /[?&](purchase|error|code)=/.test(location.search);
  window.__wohnlyApp = !home || used || returning || "__TAURI_INTERNALS__" in window;
  if (!window.__wohnlyApp) return;
  document.documentElement.className = "app";
  if (!home) document.querySelector('link[rel="canonical"]').href = "${ORIGIN}" + path;
})();`;

export function buildHome(shell) {
  const scripts = [...shell.matchAll(/<script src="([^"]+)" defer><\/script>/g)];
  if (scripts.length === 0) throw new Error("No app scripts found in dist/index.html");
  if (!shell.includes('<div id="root"></div>')) throw new Error("No #root in dist/index.html");
  let html = shell;
  for (const [tag] of scripts) html = html.replace(tag, "");
  // The app's full-height styles would stop the home page from scrolling.
  html = html.replace(/<style id="(expo-reset|wohnly-responsive-root)">/g, '<style id="$1" class="app-style" media="not all">');
  if ((html.match(/class="app-style"/g) ?? []).length !== 2) throw new Error("App styles changed in dist/index.html");
  html = html.replace(/<noscript>[\s\S]*?<\/noscript>/, "");
  html = html.replace("</head>", () => `
    <meta name="google-adsense-account" content="${ADSENSE_CLIENT}">
    <style id="site-style">${css}
html.app #site { display: none; }</style>
    <script>${HEAD_SCRIPT}
    </script>
  </head>`);
  return html.replace('<div id="root"></div>', () => `<div id="site">${chrome(body("home"), true)}</div>
<script>
if (window.__wohnlyApp) {
  document.getElementById("site").remove();
  document.getElementById("site-style").remove();
  document.querySelectorAll(".app-style").forEach(function (s) { s.removeAttribute("media"); });
  var root = document.createElement("div");
  root.id = "root";
  document.body.appendChild(root);
  ${JSON.stringify(scripts.map((s) => s[1]))}.forEach(function (src) {
    var s = document.createElement("script");
    s.src = src;
    s.async = false;
    document.body.appendChild(s);
  });
}
</script>`);
}

function appShell(shell, { path, title, description }) {
  const canonical = /<link rel="canonical"[^>]*>/;
  if (!canonical.test(shell)) throw new Error("No canonical link in dist/index.html");
  // Signing in returns to "/", so remember the app the way index.html does.
  if (!path) return shell.replace(canonical, `<meta name="robots" content="noindex">
    <script>try { localStorage.setItem("wohnly_app_opened", "1"); } catch (e) {}</script>`);
  return shell
    .replace(canonical, `<link rel="canonical" href="${ORIGIN}${path}" />`)
    .replace(/<title>[^<]*<\/title>/, `<title>${title} | Wohnly</title>`)
    .replace(/<meta name="description" content="[^"]*"/, `<meta name="description" content="${description}"`);
}

const legal = [
  { path: "/privacy-policy", title: "Privacy policy", description: "What data Wohnly collects, what it is used for and what is end-to-end encrypted." },
  { path: "/terms-of-service", title: "Terms of service", description: "The terms for using Wohnly." },
  { path: "/support", title: "Support", description: "Answers to common questions about Wohnly, and how to contact us." },
];

function main() {
  const dist = resolve(root, "dist");
  const write = (name, content) => writeFileSync(resolve(dist, name), content);
  const shell = readFileSync(resolve(dist, "index.html"), "utf8");
  if (shell.includes('id="site"')) throw new Error("The site is already built. Export the web app again first.");
  if (!existsSync(resolve(dist, "assets/images/icon.png"))) throw new Error("Run scripts/inject-adsense.mjs first");

  write("app.html", appShell(shell, {}));
  for (const info of legal) write(`${info.path.slice(1)}.html`, appShell(shell, info));
  write("index.html", buildHome(shell));
  for (const g of guides) write(`${g.slug}.html`, page(g, true));
  for (const p of [...tools, ...others]) write(`${p.slug}.html`, page(p));

  const urls = ["/", ...[...others, ...guides, ...tools].map(publicPath), ...legal.map((l) => l.path)];
  write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${ORIGIN}${u}</loc></url>`).join("\n")}
</urlset>
`);
  checkSite();
  console.log(`Built the home page and ${guides.length + tools.length + others.length} public pages`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();

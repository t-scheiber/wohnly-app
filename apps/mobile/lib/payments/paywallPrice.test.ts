import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { paywallCtaLabel, toPaywallPrice } from "./paywallPrice";

const t = (key: string, options?: Record<string, unknown>) => (options?.price ? `${key}(${options.price})` : key);

test("uses the store price as given, trimmed", () => {
  assert.deepEqual(toPaywallPrice(" CHF 6.00 "), { status: "ready", text: "CHF 6.00" });
  assert.equal(paywallCtaLabel(toPaywallPrice("5,99 €"), t), "settings.paywallCta(5,99 €)");
});

test("a missing or empty store price never turns into a made-up amount", () => {
  for (const missing of [null, undefined, "", "   "]) {
    const price = toPaywallPrice(missing);
    assert.deepEqual(price, { status: "unavailable" });
    assert.equal(paywallCtaLabel(price, t), "settings.paywallCtaNoPrice");
  }
  assert.equal(paywallCtaLabel({ status: "loading" }, t), "settings.paywallCtaNoPrice");
});

test("no catalog ships a fallback price, and every catalog can say the price is unavailable", () => {
  const dir = join(__dirname, "..", "..", "i18n");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    const settings = JSON.parse(readFileSync(join(dir, file), "utf8")).settings ?? {};
    assert.equal(settings.paywallPriceFallback, undefined, `${file} still has paywallPriceFallback`);
    assert.ok(settings.paywallPriceUnavailable, `${file} lacks paywallPriceUnavailable`);
    assert.ok(settings.paywallCtaNoPrice && !settings.paywallCtaNoPrice.includes("{{"), `${file} paywallCtaNoPrice`);
    assert.ok(!/\d/.test(settings.paywallCtaNoPrice ?? ""), `${file} paywallCtaNoPrice has a number`);
  }
  const source = readFileSync(join(__dirname, "..", "..", "components", "common", "Paywall.tsx"), "utf8");
  assert.ok(!source.includes("paywallPriceFallback"), "Paywall.tsx still reads the fallback key");
});

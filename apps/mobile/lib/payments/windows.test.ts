import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { windowsBilling, WindowsVerificationError } from "./windows";
import { LIFETIME_SKU } from "./lifetime";

const product = { productId: LIFETIME_SKU, productType: "inapp", priceAmountMicros: 5990000, formattedPrice: "5,99 €" };
const purchase = { productId: LIFETIME_SKU, purchaseState: 0, jwsRepresentation: "fixture" };
const target = { kind: "windows" as const, priceString: product.formattedPrice };
function fixture(options: { cancelled?: boolean; owned?: boolean; keyFailed?: boolean; item?: typeof product; receipt?: typeof purchase; verified?: boolean } = {}) {
  const calls: string[] = [];
  const billing = windowsBilling({
    async invoke<T>(command: string, args: Record<string, unknown>) {
      calls.push(command);
      if (command.endsWith("get_products")) return { products: [options.item ?? product] } as T;
      if (command.endsWith("get_product_status")) return { productId: LIFETIME_SKU, isOwned: !!options.owned } as T;
      const payload = args.payload as Record<string, unknown>;
      assert.equal(payload.serviceTicket, "collections");
      assert.equal(payload.publisherUserId, "owner");
      const receipt = options.receipt ?? purchase;
      if (command.endsWith("restore_purchases")) return { purchases: [receipt] } as T;
      assert.equal(command, "plugin:iap|purchase");
      assert.equal(payload.productId, LIFETIME_SKU);
      if (options.cancelled) throw "Purchase was not completed";
      if (options.keyFailed) throw new Error("Store key unavailable after checkout");
      return receipt as T;
    },
    async post<T>(path: string, body: unknown) {
      calls.push(path);
      if (path.endsWith("ticket")) {
        assert.equal((body as { userId: string }).userId, "buyer");
        return { serviceTicket: "collections", publisherUserId: "owner" } as T;
      }
      assert.deepEqual(body, { key: "fixture" });
      return { verified: options.verified ?? true } as T;
    },
  });
  return { ...billing, calls };
}

test("Microsoft Store checkout requires the visible one-time price and a verified collection", async () => {
  const client = fixture();
  assert.equal(await client.buy("buyer", target), "purchased");
  assert.deepEqual(client.calls, ["plugin:iap|get_products", "plugin:iap|get_product_status", "/api/windows-store/ticket",
    "plugin:iap|purchase", "/api/windows-store/verify"]);
  for (const change of [{ productId: "other" }, { productType: "subs" }, { priceAmountMicros: 0 }, { formattedPrice: "7 €" }]) {
    const changed = fixture({ item: { ...product, ...change } });
    await assert.rejects(changed.buy("buyer", target));
    assert.deepEqual(changed.calls, ["plugin:iap|get_products"]);
  }
  const owned = fixture({ owned: true });
  await assert.rejects(owned.buy("buyer", target), WindowsVerificationError);
  assert.deepEqual(owned.calls, ["plugin:iap|get_products", "plugin:iap|get_product_status"]);
  await assert.rejects(fixture({ keyFailed: true }).buy("buyer", target), WindowsVerificationError);
  const cancelled = fixture({ cancelled: true });
  assert.equal(await cancelled.buy("buyer", target), "cancelled");
  assert.equal(cancelled.calls.includes("/api/windows-store/verify"), false);
  await assert.rejects(fixture({ verified: false }).buy("buyer", target), WindowsVerificationError);
});

test("Restore never buys, trusts a local-only license or restores an unrelated item", async () => {
  const client = fixture();
  assert.equal(await client.restore("buyer"), true);
  assert.deepEqual(client.calls, ["/api/windows-store/ticket", "plugin:iap|restore_purchases", "/api/windows-store/verify"]);
  await assert.rejects(fixture({ receipt: { ...purchase, jwsRepresentation: "" } }).restore("buyer"));
  await assert.rejects(fixture({ verified: false }).restore("buyer"));
  for (const change of [{ productId: "other" }, { purchaseState: 2 }]) {
    assert.equal(await fixture({ receipt: { ...purchase, ...change } }).restore("buyer"), false);
  }
});

test("only Windows receives Tauri checkout permissions", () => {
  const path = resolve(__dirname, "../../../desktop/tauri/capabilities/windows-store.json");
  const capability = JSON.parse(readFileSync(path, "utf8"));
  assert.deepEqual(capability.platforms, ["windows"]);
  assert.deepEqual(capability.windows, ["main"]);
  assert.deepEqual(capability.permissions, ["iap:allow-get-products", "iap:allow-purchase"]);
});

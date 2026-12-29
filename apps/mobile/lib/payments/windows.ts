import { LIFETIME_SKU } from "./lifetime";
import { isPurchaseCancelled, StoreUnavailableError, withStoreTimeout, type PurchaseOutcome } from "./store-request";

type Product = { productId: string; productType: string; formattedPrice?: string; priceAmountMicros?: number };
type Receipt = { productId: string; purchaseState: number; jwsRepresentation?: string };
type Ticket = { publisherUserId: string; serviceTicket: string };
type Bridge = {
  invoke<T>(command: string, args: Record<string, unknown>): Promise<T>;
  post<T>(path: string, body: unknown): Promise<T>;
};
export class WindowsVerificationError extends Error {}

export type WindowsOffer = { kind: "windows"; priceString: string };

export function windowsBilling(bridge: Bridge) {
  const product = { productId: LIFETIME_SKU, productType: "inapp" };
  const unavailable = () => new StoreUnavailableError("Microsoft Store unavailable");
  async function offer(): Promise<WindowsOffer | null> {
    const { products } = await withStoreTimeout(bridge.invoke<{ products: Product[] }>("plugin:iap|get_products", {
      payload: { productIds: [LIFETIME_SKU], productType: "inapp" },
    }));
    const item = products.find(p => p.productId === LIFETIME_SKU && p.productType === "inapp");
    const priceString = item?.formattedPrice?.trim();
    return priceString && Number.isSafeInteger(item?.priceAmountMicros) && Number(item?.priceAmountMicros) > 0
      ? { kind: "windows", priceString } : null;
  }

  async function ticket(userId: string, action: "buy" | "restore") {
    const { publisherUserId, serviceTicket } = await withStoreTimeout(
      bridge.post<Ticket>("/api/windows-store/ticket", { userId, action }));
    if (!publisherUserId || !serviceTicket) throw unavailable();
    return { publisherUserId, serviceTicket };
  }

  async function verify(receipt: Receipt) {
    if (receipt.productId !== LIFETIME_SKU || receipt.purchaseState !== 0 || !receipt.jwsRepresentation) {
      throw unavailable();
    }
    const result = await withStoreTimeout(bridge.post<{ verified: boolean }>(
      "/api/windows-store/verify", { key: receipt.jwsRepresentation }));
    if (result.verified !== true) throw unavailable();
    return true;
  }

  async function buy(userId: string, shown: WindowsOffer): Promise<PurchaseOutcome> {
    if ((await offer())?.priceString !== shown.priceString) throw unavailable();
    // Ownership may have changed since the paywall opened.
    const license = await withStoreTimeout(bridge.invoke<{ productId: string; isOwned: boolean }>(
      "plugin:iap|get_product_status", { payload: product }));
    if (license.productId !== LIFETIME_SKU || typeof license.isOwned !== "boolean") throw unavailable();
    if (license.isOwned) throw new WindowsVerificationError();
    const options = await ticket(userId, "buy");
    let purchase: Receipt;
    try {
      // The buyer controls the native confirmation dialog. Never time it out or retry it.
      purchase = await bridge.invoke<Receipt>("plugin:iap|purchase", { payload: { ...product, ...options } });
    } catch (error) {
      if (isPurchaseCancelled(error)) return "cancelled";
      // The plugin can fail while minting a key after a successful charge.
      throw new WindowsVerificationError();
    }
    try {
      await verify(purchase);
      return "purchased";
    } catch {
      // The Store may already have charged the customer. Guide them to
      // Restore instead of offering another attempt at checkout.
      throw new WindowsVerificationError();
    }
  }

  async function restore(userId: string) {
    const options = await ticket(userId, "restore");
    const { purchases } = await withStoreTimeout(bridge.invoke<{ purchases: Receipt[] }>(
      "plugin:iap|restore_purchases", { payload: { productType: "inapp", ...options } }));
    const found = purchases.find(p => p.productId === LIFETIME_SKU && p.purchaseState === 0);
    return found ? verify(found) : false;
  }
  return { offer, buy, restore };
}

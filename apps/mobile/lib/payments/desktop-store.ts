import { isTauri, tauriInvoke } from "@/lib/auth/tauri";
import { StoreUnavailableError, withStoreTimeout } from "./store-request";

export const DESKTOP_PRO_PRODUCT_ID =
  process.env.EXPO_PUBLIC_DESKTOP_PRO_PRODUCT_ID ?? "wohnly_pro_lifetime";

interface Purchase {
  productId: string;
  purchaseState: number;
}

interface RestoreResponse {
  purchases: Purchase[];
}

interface ProductStatus {
  productId: string;
  isOwned: boolean;
  purchaseState?: number;
}

function requireDesktopStore() {
  if (!isTauri()) throw new Error("Desktop store purchases require the desktop app.");
}

// Keep legacy restores available. The plugin alone cannot associate a new
// sale with the signed-in Wohnly account or revoke it on another platform.
export async function restoreDesktopPro(): Promise<boolean> {
  requireDesktopStore();
  const result = await withStoreTimeout(tauriInvoke<RestoreResponse>("plugin:iap|restore_purchases", {
    payload: { productType: "inapp" },
  }));
  const restored = result.purchases.some(
    (purchase) =>
      purchase.productId === DESKTOP_PRO_PRODUCT_ID && purchase.purchaseState === 0,
  );
  // The macOS plugin skips receipts when the catalog lookup fails.
  // Its direct status check can still see the verified entitlement.
  return restored || checkDesktopPro();
}

export async function checkDesktopPro(): Promise<boolean> {
  if (!isTauri()) return false;
  const status = await withStoreTimeout(tauriInvoke<ProductStatus>("plugin:iap|get_product_status", {
    payload: {
      productId: DESKTOP_PRO_PRODUCT_ID,
      productType: "inapp",
    },
  }));
  if (status.productId !== DESKTOP_PRO_PRODUCT_ID || typeof status.isOwned !== "boolean" ||
      (status.isOwned && status.purchaseState == null)) {
    throw new StoreUnavailableError("The store returned an incomplete ownership check.");
  }
  return status.isOwned && status.purchaseState === 0;
}

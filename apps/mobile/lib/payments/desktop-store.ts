import { isTauri, tauriInvoke } from "@/lib/auth/tauri";
import { withStoreTimeout } from "./store-request";

export const DESKTOP_PRO_PRODUCT_ID =
  process.env.EXPO_PUBLIC_DESKTOP_PRO_PRODUCT_ID ?? "wohnly_pro_lifetime";
export const DESKTOP_PRO_CHANGED_EVENT = "wohnly:desktop-pro-changed";

interface Purchase {
  productId: string;
  purchaseState: number;
}

interface RestoreResponse {
  purchases: Purchase[];
}

interface ProductStatus {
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
  const result = await tauriInvoke<RestoreResponse>("plugin:iap|restore_purchases", {
    payload: { productType: "inapp" },
  });
  const restored = result.purchases.some(
    (purchase) =>
      purchase.productId === DESKTOP_PRO_PRODUCT_ID && purchase.purchaseState === 0,
  );
  window.dispatchEvent(new Event(DESKTOP_PRO_CHANGED_EVENT));
  return restored;
}

export async function checkDesktopPro(): Promise<boolean> {
  if (!isTauri()) return false;
  const status = await withStoreTimeout(tauriInvoke<ProductStatus>("plugin:iap|get_product_status", {
    payload: {
      productId: DESKTOP_PRO_PRODUCT_ID,
      productType: "inapp",
    },
  }));
  return status.isOwned && status.purchaseState === 0;
}

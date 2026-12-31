import { api, apiPost } from "@/lib/api/client";
import { windowsBilling } from "./windows";
import { getDistributionChannel, isTauri, tauriInvoke } from "@/lib/auth/tauri";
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

export const windowsStore = windowsBilling({ invoke: tauriInvoke, post: apiPost });

export async function desktopAccess() {
  const os = await tauriInvoke<string>("platform_os");
  if (os !== "windows") return { local: await checkDesktopPro(), canBuy: false };
  // Microsoft ownership is account-bound on the API. A local license only
  // suppresses duplicate purchases, even when the user switches accounts.
  if (await getDistributionChannel() !== "microsoft_store") return { local: false, canBuy: false };
  const enabled = await withStoreTimeout(api<{ enabled: boolean }>("/api/windows-store/status"))
    .then(status => status.enabled === true).catch(() => false);
  return { local: false, canBuy: enabled && !(await checkDesktopPro()) };
}

export async function restoreDesktopPro(userId: string) {
  requireDesktopStore();
  if (await withStoreTimeout(tauriInvoke<string>("platform_os")) === "windows") {
    const restored = await withStoreTimeout(getDistributionChannel()) === "microsoft_store"
      && await windowsStore.restore(userId);
    // Only the API can grant Windows access, even after a successful Restore.
    // An empty collection tells us nothing about checkout eligibility.
    return { restored, access: restored ? { local: false, canBuy: false } : undefined };
  }
  const result = await withStoreTimeout(tauriInvoke<RestoreResponse>("plugin:iap|restore_purchases", {
    payload: { productType: "inapp" },
  }));
  const restored = result.purchases.some(
    (purchase) =>
      purchase.productId === DESKTOP_PRO_PRODUCT_ID && purchase.purchaseState === 0,
  );
  // The macOS plugin skips receipts when the catalog lookup fails.
  // Its direct status check can still see the verified entitlement.
  const local = restored || await checkDesktopPro();
  return { restored: local, access: { local, canBuy: false } };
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

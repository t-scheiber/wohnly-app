import { api, apiPost } from "@/lib/api/client";
import { windowsBilling } from "./windows";
import { getDistributionChannel, isTauri, tauriInvoke } from "@/lib/auth/tauri";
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

export async function restoreDesktopPro(userId: string): Promise<boolean> {
  requireDesktopStore();
  if (await tauriInvoke<string>("platform_os") === "windows") {
    if (await getDistributionChannel() !== "microsoft_store") return false;
    return windowsStore.restore(userId);
  }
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
  if (status.productId !== DESKTOP_PRO_PRODUCT_ID || typeof status.isOwned !== "boolean" ||
      (status.isOwned && status.purchaseState == null)) throw new Error("Incomplete store status");
  return status.isOwned && status.purchaseState === 0;
}

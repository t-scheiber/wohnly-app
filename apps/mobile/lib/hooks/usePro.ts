import { createContext, useContext, useState, useEffect } from "react";
import { Platform } from "react-native";
import { withStoreTimeout } from "@/lib/payments/store-request";
import { resolveAccess } from "@/lib/payments/access";
import { initRevenueCat, REVENUECAT_ENTITLEMENT_ID } from "@/lib/payments/setup";
import Purchases from "react-native-purchases";
import type { CustomerInfo } from "react-native-purchases";
import { useEntitlements } from "@/lib/api/queries";
import { authClient } from "@/lib/auth/client";
import { isTauri } from "@/lib/auth/tauri";
import {
  desktopAccess,
  DESKTOP_PRO_CHANGED_EVENT,
} from "@/lib/payments/desktop-store";

// The API shares web and mobile grants across the user's devices.
// A legacy desktop receipt applies only to the local store installation.
export function useProProvider() {
  const [customer, setCustomer] = useState<{ userId: string; info: CustomerInfo | null }>();
  const [attempt, setAttempt] = useState(0);
  const [desktopPro, setDesktopPro] = useState<boolean | undefined>(false);
  const [windowsBuyer, setWindowsBuyer] = useState<string>();
  const [desktopLoading, setDesktopLoading] = useState(isTauri());

  const { data: session } = authClient.useSession();

  const userId = session?.user?.id;
  const api = useEntitlements(userId);
  const customerInfo = customer?.userId === userId ? customer?.info : undefined;

  useEffect(() => {
    if (Platform.OS === "web" || !userId) return;
    let disposed = false;
    let listening = false;
    let receivedUpdate = false;
    const update = (info: CustomerInfo) => {
      receivedUpdate = true;
      if (!disposed) setCustomer({ userId, info });
    };

    setCustomer(undefined);
    void withStoreTimeout(initRevenueCat(userId)).then(async () => {
      if (disposed) return;
      Purchases.addCustomerInfoUpdateListener(update);
      listening = true;
      const info = await withStoreTimeout(Purchases.getCustomerInfo());
      if (!receivedUpdate) update(info);
    }).catch(() => {
      if (!disposed && !receivedUpdate) setCustomer({ userId, info: null });
    });
    return () => {
      disposed = true;
      if (listening) Purchases.removeCustomerInfoUpdateListener(update);
    };
  }, [userId, attempt]);

  useEffect(() => {
    if (!isTauri()) return;
    setWindowsBuyer(undefined);
    if (!userId) {
      setDesktopPro(false);
      setDesktopLoading(false);
      return;
    }

    let request = 0;
    const refresh = async () => {
      const current = ++request;
      const store = await withStoreTimeout(desktopAccess()).catch(() => undefined);
      if (request === current) {
        setDesktopPro(store?.local);
        setWindowsBuyer(store?.canBuy ? userId : undefined);
        setDesktopLoading(false);
      }
    };
    setDesktopLoading(true);
    void refresh();
    window.addEventListener(DESKTOP_PRO_CHANGED_EVENT, refresh);
    return () => {
      request++;
      window.removeEventListener(DESKTOP_PRO_CHANGED_EVENT, refresh);
    };
  }, [userId, attempt]);

  const storePro = Platform.OS === "web" ? desktopPro :
    customerInfo ? !!customerInfo.entitlements.active[REVENUECAT_ENTITLEMENT_ID] : undefined;
  const platform = isTauri() ? "desktop" : Platform.OS === "web" ? "web" : "native";
  const apiPro = !userId || (api.isError && !api.data?.pro) ? undefined : api.data?.pro;
  const access = resolveAccess(apiPro, storePro, platform);
  const isLoading = api.isLoading || desktopLoading ||
    (!!userId && Platform.OS !== "web" && customerInfo === undefined);
  const needsRetry = !access.isPro && !isLoading && (apiPro == null || storePro == null);
  const retryAccess = () => {
    if (!userId || !needsRetry) return;
    if (apiPro == null) void api.refetch();
    if (storePro == null) setAttempt((value) => value + 1);
  };
  const windowsCheckout = isTauri() && !!userId && windowsBuyer === userId && !isLoading &&
    apiPro === false && storePro === false;
  return { ...access, windowsCheckout, canUpgrade: access.canUpgrade || windowsCheckout,
    isLoading, needsRetry, retryAccess, customerInfo: customerInfo ?? null };
}

// Settings, consent and every banner must see the same SDK result. A retry in
// Settings also repairs the app-wide check after an offline launch.
export const ProContext = createContext<ReturnType<typeof useProProvider> | null>(null);

export function usePro() {
  const pro = useContext(ProContext);
  if (!pro) throw new Error("usePro requires the signed-in app provider");
  return pro;
}

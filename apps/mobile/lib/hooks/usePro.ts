import { createContext, useContext, useState, useEffect, useRef, useCallback } from "react";
import { Platform } from "react-native";
import { createStoreMonitor } from "@/lib/payments/store-monitor";
import { withStoreTimeout } from "@/lib/payments/store-request";
import { resolveAccess } from "@/lib/payments/access";
import { initRevenueCat, REVENUECAT_ENTITLEMENT_ID } from "@/lib/payments/setup";
import Purchases from "react-native-purchases";
import type { CustomerInfo } from "react-native-purchases";
import { useEntitlements } from "@/lib/api/queries";
import { authClient } from "@/lib/auth/client";
import { isTauri } from "@/lib/auth/tauri";
import {
  checkDesktopPro,
  restoreDesktopPro,
} from "@/lib/payments/desktop-store";

// The API shares web and mobile grants across the user's devices.
// A legacy desktop receipt applies only to the local store installation.
export function useProProvider() {
  const [customer, setCustomer] = useState<{ userId: string; info: CustomerInfo | null }>();
  const [attempt, setAttempt] = useState(0);
  const [desktopPro, setDesktopPro] = useState<boolean | undefined>(false);
  const [desktopLoading, setDesktopLoading] = useState(isTauri());

  const { data: session } = authClient.useSession();

  const userId = session?.user?.id;
  const api = useEntitlements(userId);
  const customerInfo = customer?.userId === userId ? customer?.info : undefined;

  const refresh = useRef<() => Promise<void>>(undefined);
  const refreshStore = useCallback(() => { void refresh.current?.(); }, []);
  const receiveDesktop = useRef<(owned: boolean) => void>(undefined);
  const restoreDesktop = useCallback(async () => {
    const owned = await restoreDesktopPro();
    receiveDesktop.current?.(owned);
    return owned;
  }, []);
  const receive = useRef<(info: CustomerInfo) => void>(undefined);
  const applyStoreResult = useCallback((info: CustomerInfo) => receive.current?.(info), []);

  useEffect(() => {
    if (Platform.OS === "web" || !userId) return;
    let disposed = false;
    const monitor = createStoreMonitor(
      () => withStoreTimeout(Purchases.getCustomerInfo()),
      info => setCustomer({ userId, info: info ?? null }),
      info => !!info.entitlements.active[REVENUECAT_ENTITLEMENT_ID],
    );

    setCustomer(undefined);
    void withStoreTimeout(initRevenueCat(userId)).then(() => {
      if (disposed) return;
      Purchases.addCustomerInfoUpdateListener(monitor.receive);
      receive.current = monitor.receive;
      refresh.current = monitor.refresh;
      return monitor.refresh();
    }).catch(() => {
      if (!disposed) setCustomer({ userId, info: null });
    });
    return () => {
      disposed = true;
      monitor.dispose();
      if (receive.current) Purchases.removeCustomerInfoUpdateListener(monitor.receive);
      receive.current = undefined;
      refresh.current = undefined;
    };
  }, [userId, attempt]);

  useEffect(() => {
    if (!isTauri() || !userId) return;
    const monitor = createStoreMonitor(checkDesktopPro, owned => {
      setDesktopPro(owned);
      setDesktopLoading(false);
    }, owned => owned);
    setDesktopLoading(true);
    refresh.current = monitor.refresh;
    void monitor.refresh();
    receiveDesktop.current = monitor.receive;
    return () => {
      monitor.dispose();
      refresh.current = undefined;
      receiveDesktop.current = undefined;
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
  return {
    ...access, isLoading, needsRetry, retryAccess, refreshStore,
    applyStoreResult, restoreDesktop, customerInfo: customerInfo ?? null,
  };
}

// Settings, consent and every banner must see the same SDK result. A retry in
// Settings also repairs the app-wide check after an offline launch.
export const ProContext = createContext<ReturnType<typeof useProProvider> | null>(null);

export function usePro() {
  const pro = useContext(ProContext);
  if (!pro) throw new Error("usePro requires the signed-in app provider");
  return pro;
}

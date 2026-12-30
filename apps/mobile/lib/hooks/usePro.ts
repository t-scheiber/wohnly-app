import { createContext, useContext, useState, useEffect, useRef, useCallback, useMemo } from "react";
import { Platform } from "react-native";
import { createStoreMonitor } from "@/lib/payments/store-monitor";
import { StoreUnavailableError, withStoreTimeout } from "@/lib/payments/store-request";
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
  const [checking, setChecking] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const { data: session, isPending, error: sessionError } = authClient.useSession();

  const userId = session?.user?.id;
  const api = useEntitlements(userId);
  // A retry or a new login (even to the same account) starts with unknown
  // ownership. Ignore prior results before effects have a chance to run.
  const check = useMemo(() => ({ userId, attempt }), [userId, attempt]);
  const [customer, setCustomer] = useState<{ check: typeof check; info: CustomerInfo | null }>();
  const customerInfo = customer?.check === check ? customer.info : undefined;

  const refresh = useRef<() => Promise<void>>(undefined);
  const refreshStore = useCallback(() => {
    const read = refresh.current;
    if (!read) return;
    setChecking(n => n + 1);
    void read().finally(() => setChecking(n => n - 1));
  }, []);
  const receive = useRef<(info: CustomerInfo) => void>(undefined);

  // The flow can outlive the presenting screen. Keep ads paused until
  // ownership is resolved, and never write a result into a new login.
  async function checkPurchase<T>(action: (publish: (info: CustomerInfo) => void) => Promise<T>) {
    const publish = receive.current;
    const read = refresh.current;
    if (!publish || !read) throw new StoreUnavailableError("Store account unavailable.");
    setChecking(n => n + 1);
    let resolved = false;
    try {
      return await action(info => {
        resolved = true;
        publish(info);
      });
    } finally {
      if (!resolved) await read();
      setChecking(n => n - 1);
    }
  }

  useEffect(() => {
    if (Platform.OS === "web" || !userId) return;
    let disposed = false;
    const monitor = createStoreMonitor(
      () => withStoreTimeout(Purchases.getCustomerInfo()),
      info => setCustomer({ check, info: info ?? null }),
      info => !!info.entitlements.active[REVENUECAT_ENTITLEMENT_ID],
    );

    void withStoreTimeout(initRevenueCat(userId)).then(() => {
      if (disposed) return;
      Purchases.addCustomerInfoUpdateListener(monitor.receive);
      receive.current = monitor.receive;
      refresh.current = monitor.refresh;
      return monitor.refresh();
    }).catch(() => {
      if (!disposed) setCustomer({ check, info: null });
    });
    return () => {
      disposed = true;
      monitor.dispose();
      if (receive.current) Purchases.removeCustomerInfoUpdateListener(monitor.receive);
      receive.current = undefined;
      refresh.current = undefined;
    };
  }, [userId, check]);

  type DesktopAccess = Awaited<ReturnType<typeof desktopAccess>>;
  const [desktop, setDesktop] = useState<{ check: typeof check; store?: DesktopAccess }>();
  useEffect(() => {
    if (!isTauri() || !userId) return;
    let request = 0;
    const refresh = async () => {
      const current = ++request;
      const store = await withStoreTimeout(desktopAccess()).catch(() => undefined);
      if (request === current) setDesktop({ check, store });
    };
    void refresh();
    window.addEventListener(DESKTOP_PRO_CHANGED_EVENT, refresh);
    return () => {
      request++;
      window.removeEventListener(DESKTOP_PRO_CHANGED_EVENT, refresh);
    };
  }, [userId, check]);

  const desktopStatus = desktop?.check === check ? desktop : undefined;
  const desktopLoading = isTauri() && !!userId && !desktopStatus;
  const desktopPro = isTauri() ? desktopStatus?.store?.local : false;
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
  const windowsCheckout = isTauri() && !!userId && !!desktopStatus?.store?.canBuy && !isLoading &&
    apiPro === false && storePro === false;
  const canShowAds = access.canShowAds && !isPending && !sessionError &&
    checking === 0 && api.fetchStatus === "idle" && !api.isPlaceholderData;
  return { ...access, canShowAds, refreshStore, checkPurchase, windowsCheckout, canUpgrade: access.canUpgrade || windowsCheckout,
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

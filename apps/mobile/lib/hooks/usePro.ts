import { createContext, useContext, useState, useEffect, useRef, useCallback, useMemo } from "react";
import { Platform } from "react-native";
import { WindowsVerificationError, type WindowsOffer } from "@/lib/payments/windows";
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
  windowsStore,
  restoreDesktopPro,
} from "@/lib/payments/desktop-store";

// The API shares web and mobile grants across the user's devices.
// A legacy desktop receipt applies only to the local store installation.
export function useProProvider() {
  const [checking, setChecking] = useState(0);
  const { data: session, isPending, error: sessionError } = authClient.useSession();
  const userId = session?.user?.id;
  const api = useEntitlements(userId);
  const [attempt, setAttempt] = useState(0);
  // A retry or a new login (even to the same account) starts with unknown
  // ownership. Ignore prior results before effects have a chance to run.
  const check = useMemo(() => ({ userId, attempt }), [userId, attempt]);
  type DesktopAccess = Awaited<ReturnType<typeof desktopAccess>>;
  const [customer, setCustomer] = useState<{ check: typeof check; info: CustomerInfo | null }>();
  const [desktop, setDesktop] = useState<{ check: typeof check; store?: DesktopAccess }>();
  const customerInfo = customer?.check === check ? customer.info : undefined;

  const refresh = useRef<() => Promise<void>>(undefined);
  const refreshStore = useCallback(() => {
    const read = refresh.current;
    if (!read) return;
    setChecking(n => n + 1);
    void read().finally(() => setChecking(n => n - 1));
  }, []);
  const receiveDesktop = useRef<(store: DesktopAccess) => void>(undefined);
  const buyWindows = useCallback(async (offer: WindowsOffer) => {
    const receive = receiveDesktop.current;
    if (!userId || !receive) throw new StoreUnavailableError("Store account unavailable.");
    // A completed or uncertain charge closes checkout, even after the
    // paywall unmounts. Only the API can grant Pro on Windows.
    try {
      const outcome = await windowsStore.buy(userId, offer);
      if (outcome === "purchased") receive({ local: false, canBuy: false });
      return outcome;
    } catch (error) {
      if (error instanceof WindowsVerificationError) receive({ local: false, canBuy: false });
      throw error;
    }
  }, [userId]);
  const restoreDesktop = useCallback(async () => {
    const receive = receiveDesktop.current;
    if (!userId || !receive) throw new StoreUnavailableError("Store account unavailable.");
    const { restored, access } = await restoreDesktopPro(userId);
    // Keep the original account's receiver. Sign-out disposes it.
    if (access) receive(access);
    return restored;
  }, [userId]);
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

  useEffect(() => {
    if (!isTauri() || !userId) return;
    const monitor = createStoreMonitor(
      () => withStoreTimeout(desktopAccess()),
      store => setDesktop({ check, store }),
      store => store.local,
    );
    refresh.current = monitor.refresh;
    void monitor.refresh();
    receiveDesktop.current = monitor.receive;
    return () => {
      monitor.dispose();
      refresh.current = undefined;
      receiveDesktop.current = undefined;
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
  // Hide placements during a background refresh without cancelling a
  // consent dialog when iOS returns to the foreground.
  const consentEligible = access.canShowAds && !isPending && !sessionError && !api.isPlaceholderData;
  const canShowAds = consentEligible && checking === 0 && api.fetchStatus === "idle";
  return {
    ...access, consentEligible, canShowAds, windowsCheckout, canUpgrade: access.canUpgrade || windowsCheckout,
    isLoading, needsRetry, retryAccess, refreshStore,
    checkPurchase, buyWindows, restoreDesktop, customerInfo: customerInfo ?? null,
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

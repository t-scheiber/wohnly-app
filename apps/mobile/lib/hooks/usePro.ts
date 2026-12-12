import { useState, useEffect } from "react";
import { Platform } from "react-native";
import { resolveAccess } from "@/lib/payments/access";
import { initRevenueCat, REVENUECAT_ENTITLEMENT_ID } from "@/lib/payments/setup";
import Purchases from "react-native-purchases";
import type { CustomerInfo } from "react-native-purchases";
import { useEntitlements } from "@/lib/api/queries";
import { authClient } from "@/lib/auth/client";
import { isTauri } from "@/lib/auth/tauri";
import {
  checkDesktopPro,
  DESKTOP_PRO_CHANGED_EVENT,
} from "@/lib/payments/desktop-store";

/**
 * Hook to check and reactively track the user's Pro status.
 *
 * Combines two sources so paying on ANY platform grants Pro everywhere:
 * - RevenueCat (mobile in-app purchases — iOS/Android)
 * - API entitlements (database — Stripe web/desktop purchases + RevenueCat webhooks)
 *
 * A user is Pro if EITHER source says so.
 */
export function usePro() {
  const [customer, setCustomer] = useState<{ userId: string; info: CustomerInfo | null }>();
  const [desktopPro, setDesktopPro] = useState(false);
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
    void initRevenueCat(userId).then(async () => {
      if (disposed) return;
      Purchases.addCustomerInfoUpdateListener(update);
      listening = true;
      const info = await Purchases.getCustomerInfo();
      if (!receivedUpdate) update(info);
    }).catch(() => {
      if (!disposed && !receivedUpdate) setCustomer({ userId, info: null });
    });
    return () => {
      disposed = true;
      if (listening) Purchases.removeCustomerInfoUpdateListener(update);
    };
  }, [userId]);

  useEffect(() => {
    if (!isTauri()) return;
    if (!session) {
      setDesktopPro(false);
      setDesktopLoading(false);
      return;
    }

    const refresh = () => checkDesktopPro()
      .then(setDesktopPro)
      .catch(() => setDesktopPro(false))
      .finally(() => setDesktopLoading(false));

    setDesktopLoading(true);
    void refresh();
    window.addEventListener(DESKTOP_PRO_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(DESKTOP_PRO_CHANGED_EVENT, refresh);
  }, [session]);

  const storePro = Platform.OS === "web" ? desktopPro :
    customerInfo ? !!customerInfo.entitlements.active[REVENUECAT_ENTITLEMENT_ID] : undefined;
  const access = resolveAccess(api.data?.pro, storePro, !!userId && !isTauri() && !api.isError);
  const isLoading = api.isLoading || desktopLoading ||
    (!!userId && Platform.OS !== "web" && customerInfo === undefined);
  return { ...access, isLoading, customerInfo: customerInfo ?? null };
}

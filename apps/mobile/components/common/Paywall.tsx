import { openUrl } from "@/lib/utils/open-url";
import { useEffect, useRef, useState } from "react";
import { View, Text, Platform, ScrollView, TouchableOpacity } from "react-native";
import { Alert } from "@/lib/utils/alert";
import { useTranslation } from "react-i18next";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { Badge } from "../ui/Badge";
import { Spinner } from "../ui/Spinner";
import {
  resolvePaywallPurchaseTarget,
  type PaywallPurchaseTarget,
  isRevenueCatStoreSetupError,
  purchaseLifetime,
  restorePurchases,
} from "@/lib/payments/setup";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { usePro } from "@/lib/hooks/usePro";
import { authClient } from "@/lib/auth/client";
import { TITLE_MAX_FONT_SCALE } from "@/constants/typography";
import { paywallCtaLabel, toPaywallPrice, type PaywallPrice } from "@/lib/payments/paywallPrice";
import { StoreUnavailableError } from "@/lib/payments/store-request";

import { windowsStore } from "@/lib/payments/desktop-store";
import { WindowsVerificationError, type WindowsOffer } from "@/lib/payments/windows";

interface PaywallProps {
  windowsCheckout?: boolean;
  canBuy: boolean;
  onPurchased?: () => void;
  onRestored?: () => void;
  onDismiss?: () => void;
}

export function Paywall({ windowsCheckout = false, canBuy, onPurchased, onRestored, onDismiss }: PaywallProps) {
  const { checkPurchase, buyWindows, restoreDesktop } = usePro();
  const { data: session } = authClient.useSession();
  const userId = session?.user?.id;
  const { t } = useTranslation();
  const colorScheme = useColorScheme() ?? "light";
  const colors = Colors[colorScheme];
  const [purchasing, setPurchasing] = useState(false);
  const [verifyPending, setVerifyPending] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const inFlight = useRef(false);
  const [attempt, setAttempt] = useState(0);
  const [offer, setOffer] = useState<{
    userId: string;
    target: PaywallPurchaseTarget | WindowsOffer | null;
  }>();

  useEffect(() => {
    if (!userId || (Platform.OS === "web" && !windowsCheckout)) return;
    let active = true;
    void (windowsCheckout ? windowsStore.offer() : resolvePaywallPurchaseTarget(userId)).catch(() => null).then((target) => {
      if (active) setOffer({ userId, target });
    });
    return () => { active = false; };
  }, [userId, attempt, windowsCheckout]);

  const retryPrice = () => {
    setOffer(undefined);
    setAttempt((value) => value + 1);
  };

  // Keep the exact store item the user saw. A second lookup at purchase
  // time could return a different offering or a different price.
  const target = offer?.userId === userId ? offer?.target : undefined;
  const price: PaywallPrice = target === undefined
    ? { status: "loading" }
    : toPaywallPrice(target?.kind === "windows" ? target.priceString : target?.kind === "package" ? target.pkg.product.priceString : target?.product.priceString);

  if (Platform.OS === "web" && !windowsCheckout) {
    return (
      <View style={{ padding: 24, alignItems: "center" }}>
        <Text style={{ color: colors.text, fontSize: 16 }}>
          {t("settings.premiumWebOnly")}
        </Text>
      </View>
    );
  }

  const canPurchase = canBuy && !verifyPending && price.status === "ready" && !purchasing && !restoring;
  const handlePurchase = async () => {
    if (!canPurchase || !userId || !target || inFlight.current) return;
    inFlight.current = true;
    setPurchasing(true);
    try {
      const outcome = target.kind === "windows"
        ? await buyWindows(target)
        : await checkPurchase(publish => purchaseLifetime(userId, target, publish));
      if (outcome === "purchased") {
        onPurchased?.();
      } else if (outcome === "not_active") {
        Alert.alert(t("settings.pro"), t("settings.premiumCouldNotLoadOfferings"));
      }
    } catch (err: unknown) {
      if (err instanceof WindowsVerificationError) {
        setVerifyPending(true);
        onDismiss?.();
        Alert.alert(t("settings.pro"), t("settings.windowsVerificationPending"));
        return;
      }
      if (err instanceof StoreUnavailableError || isRevenueCatStoreSetupError(err)) {
        Alert.alert(t("settings.pro"), t("settings.premiumCouldNotLoadOfferings"));
        return;
      }
      Alert.alert(
        t("common.error"),
        err instanceof Error ? err.message : t("common.error"),
      );
    } finally {
      inFlight.current = false;
      setPurchasing(false);
    }
  };

  const handleRestore = async () => {
    if (!userId || inFlight.current) return;
    inFlight.current = true;
    setRestoring(true);
    try {
      const success = windowsCheckout
        ? await restoreDesktop()
        : await checkPurchase(publish => restorePurchases(userId, publish));
      if (success) {
        Alert.alert(t("settings.pro"), t("settings.restoreSuccess"));
        (onRestored ?? onPurchased)?.();
      } else {
        Alert.alert(t("settings.pro"), t("settings.restoreNone"));
      }
    } catch (err: unknown) {
      if (err instanceof StoreUnavailableError || isRevenueCatStoreSetupError(err)) {
        Alert.alert(t("settings.pro"), t("settings.premiumCouldNotLoadOfferings"));
        return;
      }
      Alert.alert(
        t("common.error"),
        err instanceof Error ? err.message : t("common.error"),
      );
    } finally {
      inFlight.current = false;
      setRestoring(false);
    }
  };

  return (
    <ScrollView keyboardShouldPersistTaps="handled"
      style={{ flex: 1 }}
      contentContainerStyle={{ padding: 24, gap: 20, paddingBottom: 40 }}
    >
      <View style={{ alignItems: "center" }}>
        {/* Badge aligns itself to the start; the wrapper is what gets centered. */}
        <View>
          <Badge variant="success">{t("settings.paywallLifetimeBadge")}</Badge>
        </View>
        <Text accessibilityRole="header" maxFontSizeMultiplier={TITLE_MAX_FONT_SCALE} style={{ fontSize: 28, fontWeight: "bold", color: colors.text, marginTop: 12 }}>
          {t("settings.paywallTitle")}
        </Text>
        <Text style={{ fontSize: 16, color: colors.textSecondary, textAlign: "center", marginTop: 8 }}>
          {t("settings.paywallSubtitle")}
        </Text>
      </View>

      <View style={{ alignItems: "center" }}>
        {price.status === "ready" ? (
          <Text maxFontSizeMultiplier={TITLE_MAX_FONT_SCALE} style={{ fontSize: 48, fontWeight: "bold", color: colors.primary }}>
            {price.text}
          </Text>
        ) : price.status === "unavailable" ? (
          <View style={{ alignItems: "center", gap: 4, marginBottom: 4 }}>
            <Text style={{ fontSize: 18, fontWeight: "600", color: colors.text }}>
              {t("settings.paywallPriceUnavailable")}
            </Text>
            <Button variant="ghost" size="sm" onPress={retryPrice}>
              {t("common.retry")}
            </Button>
          </View>
        ) : (
          <View style={{ height: 58, justifyContent: "center" }}>
            <Spinner size="small" />
          </View>
        )}
        <Text style={{ fontSize: 14, color: colors.textSecondary }}>
          {t("settings.paywallPriceNote")}
        </Text>
      </View>

      <Card>
        <Text style={{ color: colors.text, fontSize: 17, textAlign: "center" }}>
          {t("settings.paywallFeatureNoAds")}
        </Text>
      </Card>

      <Button onPress={handlePurchase} disabled={!canPurchase} loading={purchasing} size="lg">
        {paywallCtaLabel(price, t)}
      </Button>

      <Button variant="ghost" onPress={handleRestore} disabled={purchasing || restoring} loading={restoring} size="sm">
        {t("settings.restorePurchases")}
      </Button>

      {onDismiss && (
        <Button variant="ghost" onPress={onDismiss} disabled={purchasing || restoring} size="sm">
          {t("settings.paywallMaybeLater")}
        </Button>
      )}

      {/* Legal */}
      <View style={{ gap: 8, alignItems: "center", marginTop: 8 }}>
        <Text style={{ fontSize: 11, color: colors.textSecondary, textAlign: "center", lineHeight: 16 }}>
          {t(windowsCheckout ? "settings.windowsPaywallLegal" : "settings.paywallLegal")}
        </Text>
        <View style={{ flexDirection: "row", gap: 16 }}>
          <TouchableOpacity
            onPress={() => void openUrl(Platform.OS === "ios"
              ? "https://www.apple.com/legal/internet-services/itunes/dev/stgula/"
              : "https://wohnly.app/terms-of-service").catch(() => {})}
            accessibilityRole="link"
            accessibilityLabel={t("settings.paywallTermsOfUse", "Terms of Use (EULA)")}
          >
            <Text style={{ fontSize: 11, color: colors.primary, textDecorationLine: "underline" }}>
              {t("settings.paywallTermsOfUse", "Terms of Use (EULA)")}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => void openUrl("https://wohnly.app/privacy").catch(() => {})}
            accessibilityRole="link"
            accessibilityLabel={t("common.privacyPolicy", "Privacy Policy")}
          >
            <Text style={{ fontSize: 11, color: colors.primary, textDecorationLine: "underline" }}>
              {t("common.privacyPolicy", "Privacy Policy")}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </ScrollView>
  );
}

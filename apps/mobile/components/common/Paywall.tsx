import { openUrl } from "@/lib/utils/open-url";
import { useCallback, useEffect, useState } from "react";
import { View, Text, Platform, ScrollView, TouchableOpacity } from "react-native";
import { Alert } from "@/lib/utils/alert";
import { useTranslation } from "react-i18next";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { Badge } from "../ui/Badge";
import { Spinner } from "../ui/Spinner";
import {
  getPaywallPriceString,
  isRevenueCatStoreSetupError,
  purchaseLifetime,
  restorePurchases,
} from "@/lib/payments/setup";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { isTauri } from "@/lib/auth/tauri";
import {
  getDesktopStorePrice,
  purchaseDesktopPro,
  restoreDesktopPro,
} from "@/lib/payments/desktop-store";
import { TITLE_MAX_FONT_SCALE } from "@/constants/typography";
import { paywallCtaLabel, toPaywallPrice, type PaywallPrice } from "@/lib/payments/paywallPrice";
import { StoreUnavailableError } from "@/lib/payments/store-request";

interface PaywallProps {
  onPurchased?: () => void;
  onDismiss?: () => void;
}

const proFeatures = [
  "paywallFeatureMembers",
  "paywallFeatureChores",
  "paywallFeatureCalendar",
  "paywallFeatureExpenses",
  "paywallFeatureSubscriptions",
  "paywallFeatureEncryption",
  "paywallFeatureNotifications",
  "paywallFeatureDarkMode",
  "paywallFeatureNoAds",
] as const;

export function Paywall({ onPurchased, onDismiss }: PaywallProps) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme() ?? "light";
  const colors = Colors[colorScheme];
  const [purchasing, setPurchasing] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [price, setPrice] = useState<PaywallPrice>({ status: "loading" });

  const fetchPrice = useCallback((): Promise<PaywallPrice> => {
    const request = isTauri()
      ? getDesktopStorePrice()
      : Platform.OS !== "web"
        ? getPaywallPriceString()
        : Promise.resolve(null);
    return request
      .then((priceString) => toPaywallPrice(priceString))
      .catch((): PaywallPrice => ({ status: "unavailable" }));
  }, []);

  useEffect(() => {
    let active = true;
    void fetchPrice().then((next) => {
      if (active) setPrice(next);
    });
    return () => {
      active = false;
    };
  }, [fetchPrice]);

  const retryPrice = useCallback(() => {
    setPrice({ status: "loading" });
    void fetchPrice().then(setPrice);
  }, [fetchPrice]);

  if (Platform.OS === "web" && !isTauri()) {
    return (
      <View style={{ padding: 24, alignItems: "center" }}>
        <Text style={{ color: colors.text, fontSize: 16 }}>
          {t("settings.premiumWebOnly")}
        </Text>
      </View>
    );
  }

  const canPurchase = price.status === "ready" && !purchasing && !restoring;
  const handlePurchase = async () => {
    if (!canPurchase) return;
    setPurchasing(true);
    try {
      const outcome = isTauri()
        ? await purchaseDesktopPro()
        : await purchaseLifetime();
      if (outcome === "purchased") {
        onPurchased?.();
      } else if (outcome === "not_active") {
        Alert.alert(t("settings.pro"), t("settings.premiumCouldNotLoadOfferings"));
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
      setPurchasing(false);
    }
  };

  const handleRestore = async () => {
    setRestoring(true);
    try {
      const success = isTauri()
        ? await restoreDesktopPro()
        : await restorePurchases();
      if (success) {
        Alert.alert(t("settings.pro"), t("settings.restoreSuccess"));
        onPurchased?.();
      } else {
        Alert.alert(t("settings.pro"), t("settings.restoreNone"));
      }
    } catch (err: unknown) {
      if (isRevenueCatStoreSetupError(err)) {
        Alert.alert(t("settings.pro"), t("settings.premiumCouldNotLoadOfferings"));
        return;
      }
      Alert.alert(
        t("common.error"),
        err instanceof Error ? err.message : t("common.error"),
      );
    } finally {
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
        <Text maxFontSizeMultiplier={TITLE_MAX_FONT_SCALE} style={{ fontSize: 28, fontWeight: "bold", color: colors.text, marginTop: 12 }}>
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
        {proFeatures.map((key, i) => (
          <View
            key={key}
            style={{
              flexDirection: "row",
              alignItems: "center",
              paddingVertical: 10,
              borderBottomWidth: i < proFeatures.length - 1 ? 1 : 0,
              borderBottomColor: colors.border,
              gap: 10,
            }}
          >
            <Text style={{ color: colors.success, fontSize: 16 }}>✓</Text>
            <Text style={{ color: colors.text, fontSize: 15, flex: 1 }}>
              {t(`settings.${key}`)}
            </Text>
          </View>
        ))}
      </Card>

      <Button onPress={handlePurchase} disabled={!canPurchase} loading={purchasing} size="lg">
        {paywallCtaLabel(price, t)}
      </Button>

      <Button variant="ghost" onPress={handleRestore} disabled={purchasing} loading={restoring} size="sm">
        {t("settings.restorePurchases")}
      </Button>

      {onDismiss && (
        <Button variant="ghost" onPress={onDismiss} size="sm">
          {t("settings.paywallMaybeLater")}
        </Button>
      )}

      {/* Legal */}
      <View style={{ gap: 8, alignItems: "center", marginTop: 8 }}>
        <Text style={{ fontSize: 11, color: colors.textSecondary, textAlign: "center", lineHeight: 16 }}>
          {t("settings.paywallLegal")}
        </Text>
        <View style={{ flexDirection: "row", gap: 16 }}>
          <TouchableOpacity
            onPress={() => void openUrl("https://www.apple.com/legal/internet-services/itunes/dev/stgula/").catch(() => {})}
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

import { useEffect, useState, useSyncExternalStore } from "react";
import { AppState, Linking, Platform, Pressable, Text, View } from "react-native";
import { useIsFocused } from "expo-router";
import { useNetworkState } from "expo-network";
import { useTranslation } from "react-i18next";
import { ExternalLink } from "lucide-react-native";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { bannerRequestOptions } from "@/lib/utils/bannerConsent";
import { hasModal, subscribeToModals } from "@/lib/utils/bannerVisibility";
import { usePro } from "@/lib/hooks/usePro";
import { useAdsReady, useLocalAdReady } from "@/lib/hooks/useConsent";
import { bannerId, nativeAds } from "@/lib/ads";

const destination = "https://mietfaden.thomasscheiber.com/";

function HouseAd() {
  const { t } = useTranslation();
  const colors = Colors[useColorScheme() ?? "light"];
  const label = t("houseAd.label");
  const description = t("houseAd.description");
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${label}. Mietfaden. ${description}. mietfaden.thomasscheiber.com`}
      onPress={() => { void Linking.openURL(destination).catch(() => {}); }}
      style={({ pressed }) => ({
        flexDirection: "row", alignItems: "center", gap: 12, marginHorizontal: 12,
        paddingVertical: 8, paddingHorizontal: 14, minHeight: 64, borderRadius: 12,
        backgroundColor: pressed ? colors.card : colors.muted,
        borderWidth: 1, borderColor: colors.border,
      })}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: colors.textSecondary, fontSize: 12, writingDirection: "auto" }}>{label}</Text>
        <Text style={{ color: colors.text, fontSize: 14, writingDirection: "auto" }}>
          <Text style={{ fontWeight: "700" }}>Mietfaden</Text> · {description}
        </Text>
      </View>
      <ExternalLink size={18} color={colors.primary} accessible={false} />
    </Pressable>
  );
}

// Unmount the entire attempt on withdrawal, blur or an ownership change.
// A late callback can only address the discarded instance.
function GoogleBanner() {
  const [status, setStatus] = useState<"loading" | "loaded" | "failed">("loading");
  useEffect(() => {
    if (status !== "loading") return;
    const timeout = setTimeout(() => setStatus(current => current === "loading" ? "failed" : current), 12000);
    return () => clearTimeout(timeout);
  }, [status]);

  if (status === "failed" || !nativeAds?.BannerAd || !bannerId) return <HouseAd />;
  const { BannerAd, BannerAdSize } = nativeAds;
  return (
    <View
      // Skip the Google web view, which traps TalkBack focus on Android.
      importantForAccessibility={Platform.OS === "android" ? "no-hide-descendants" : "auto"}
      style={{ alignItems: "center" }}
    >
      <BannerAd
        unitId={bannerId}
        size={BannerAdSize.ANCHORED_ADAPTIVE_BANNER}
        requestOptions={bannerRequestOptions}
        onAdLoaded={() => setStatus(current => current === "loading" ? "loaded" : current)}
        onAdFailedToLoad={() => setStatus("failed")}
      />
    </View>
  );
}

function InlineAd() {
  const network = useNetworkState();
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const delay = setTimeout(() => setSettled(true), 800);
    return () => clearTimeout(delay);
  }, []);
  const google = useAdsReady();
  const local = useLocalAdReady();
  if (!settled || (!google && !local)) return null;
  const online = network.isConnected === true && network.isInternetReachable !== false;
  return google && online ? <GoogleBanner /> : <HouseAd />;
}

function subscribeToApp(notify: () => void) {
  const subscription = AppState.addEventListener("change", notify);
  return () => subscription.remove();
}

const isActive = () => AppState.currentState === "active";

export function AdBanner({ style }: { style?: object }) {
  const { canShowAds } = usePro();
  const focused = useIsFocused();
  const covered = useSyncExternalStore(subscribeToModals, hasModal, () => true);
  const active = useSyncExternalStore(subscribeToApp, isActive, () => false);
  if (!canShowAds || bannerId === "" || !focused || !active || covered ||
      (Platform.OS !== "ios" && Platform.OS !== "android")) return null;
  return (
    <View style={[{ paddingVertical: 4, minHeight: 72, justifyContent: "center" }, style]}>
      <InlineAd />
    </View>
  );
}

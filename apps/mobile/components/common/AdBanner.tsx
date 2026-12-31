/**
 * AdMob banner for free accounts in the iOS and Android apps. Hidden for
 * Wohnly Pro.
 *
 * The web and desktop app show no ads. Google only allows AdSense next to
 * content it can review, and everything here sits behind a Google or Apple
 * sign-in its crawler cannot use. Web ads belong on the public guides
 * (apps/mobile/site).
 */
import { View, Platform } from "react-native";
import { usePro } from "@/lib/hooks/usePro";
import { useAdsReady } from "@/lib/hooks/useConsent";

export const AD_UNIT_IDS = {
  ios: process.env.EXPO_PUBLIC_ADMOB_BANNER_IOS ?? "ca-app-pub-9336334259937355/6145690883",
  android: process.env.EXPO_PUBLIC_ADMOB_BANNER_ANDROID ?? "ca-app-pub-9336334259937355/4994991829",
};

let BannerAd: any = null;
let BannerAdSize: any = null;
let TestIds: any = null;

// Only import on native platforms
if (Platform.OS !== "web") {
  try {
    const ads = require("react-native-google-mobile-ads");
    BannerAd = ads.BannerAd;
    BannerAdSize = ads.BannerAdSize;
    TestIds = ads.TestIds;
  } catch {}
}

interface AdBannerProps {
  style?: object;
}

export function AdBanner({ style }: AdBannerProps) {
  const { canShowAds } = usePro();
  // Native banners wait until consent was gathered and the SDK started.
  const adsReady = useAdsReady();

  // Neither a pending check nor a failed request confirms a free account.
  if (!canShowAds) {
    return null;
  }

  // BannerAd is never loaded on web, so web and desktop stop here.
  if (!BannerAd || !adsReady) return null;

  // Never request production inventory from development builds. Google's
  // adaptive demo unit is safe to load, inspect, and click during QA.
  const adUnitId =
    __DEV__ && TestIds?.ADAPTIVE_BANNER
      ? TestIds.ADAPTIVE_BANNER
      : Platform.select({
          ios: AD_UNIT_IDS.ios,
          android: AD_UNIT_IDS.android,
          default: AD_UNIT_IDS.android,
        });

  return (
    <View
      // TalkBack gets stuck in front of the ad's web view: swiping never reaches
      // the input field or the tabs below it. On Android it skips the ad.
      importantForAccessibility={Platform.OS === "android" ? "no-hide-descendants" : "auto"}
      style={[{ alignItems: "center", paddingVertical: 4 }, style]}
    >
      <BannerAd
        unitId={adUnitId}
        size={BannerAdSize.ANCHORED_ADAPTIVE_BANNER}
        requestOptions={{
          requestNonPersonalizedAdsOnly: false,
        }}
        onAdLoaded={() => {
          if (__DEV__) console.log("[Ads] Banner loaded", Platform.OS, adUnitId);
        }}
        onAdFailedToLoad={(error: unknown) => {
          console.warn("[Ads] Banner failed to load", Platform.OS, adUnitId, error);
        }}
      />
    </View>
  );
}

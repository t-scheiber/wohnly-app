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
import { bannerRequestOptions } from "@/lib/utils/bannerConsent";
import { usePro } from "@/lib/hooks/usePro";
import { useAdsReady } from "@/lib/hooks/useConsent";
import { bannerId, nativeAds } from "@/lib/ads";

interface AdBannerProps {
  style?: object;
}

export function AdBanner({ style }: AdBannerProps) {
  const { canShowAds } = usePro();
  // Native banners wait until consent was gathered and the SDK started.
  const adsReady = useAdsReady();

  if (!canShowAds || !adsReady || !nativeAds?.BannerAd || !bannerId) return null;
  const { BannerAd, BannerAdSize } = nativeAds;

  return (
    <View
      // TalkBack gets stuck in front of the ad's web view: swiping never reaches
      // the input field or the tabs below it. On Android it skips the ad.
      importantForAccessibility={Platform.OS === "android" ? "no-hide-descendants" : "auto"}
      style={[{ alignItems: "center", paddingVertical: 4 }, style]}
    >
      <BannerAd
        unitId={bannerId}
        size={BannerAdSize.ANCHORED_ADAPTIVE_BANNER}
        requestOptions={bannerRequestOptions}
        onAdLoaded={() => {
          if (__DEV__) console.log("[Ads] Banner loaded", Platform.OS, bannerId);
        }}
        onAdFailedToLoad={(error: unknown) => {
          console.warn("[Ads] Banner failed to load", Platform.OS, bannerId, error);
        }}
      />
    </View>
  );
}

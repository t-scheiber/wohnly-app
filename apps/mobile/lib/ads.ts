import { Platform } from "react-native";
import { demoBannerUnit } from "./utils/bannerUnit";

function loadNativeAds(): typeof import("react-native-google-mobile-ads") | undefined {
  if (Platform.OS === "web") return;
  try {
    // Expo Go and builds without the native module must remain usable.
    return require("react-native-google-mobile-ads");
  } catch {
    return undefined;
  }
}

export const nativeAds = loadNativeAds();
export const AD_QA_ENABLED = Platform.OS !== "web" && process.env.EXPO_PUBLIC_ADMOB_QA === "true";
// Keep the build flags inline so Metro removes live units from QA exports.
export const bannerId = Platform.OS === "web" ? undefined
  : __DEV__ || process.env.EXPO_PUBLIC_ADMOB_QA === "true"
    ? demoBannerUnit(Platform.OS, nativeAds?.TestIds?.ADAPTIVE_BANNER)
    : Platform.select({
        ios: process.env.EXPO_PUBLIC_ADMOB_BANNER_IOS ?? "ca-app-pub-9336334259937355/6145690883",
        android: process.env.EXPO_PUBLIC_ADMOB_BANNER_ANDROID ?? "ca-app-pub-9336334259937355/4994991829",
      });

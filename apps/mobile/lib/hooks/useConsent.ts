/**
 * GDPR consent management for Google Mobile Ads.
 * Native banners request non-personalized ads only.
 * Uses Google's User Messaging Platform (UMP) SDK bundled with react-native-google-mobile-ads.
 * The rules for when banners may load live in adConsentController.
 */
import { useEffect, useSyncExternalStore } from "react";
import { AppState, Platform } from "react-native";
import { AD_QA_ENABLED, nativeAds } from "@/lib/ads";
import { consentRequestOptions } from "@/lib/utils/consentOptions";
import {
  createAdConsentController,
  type AdConsentController,
  type AdConsentState,
} from "@/lib/utils/adConsentController";

const MobileAds = nativeAds?.default ?? nativeAds?.MobileAds;
const AdsConsent = nativeAds?.AdsConsent;

function appleTracking() {
  const tracking: typeof import("expo-tracking-transparency") = require("expo-tracking-transparency");
  if (Platform.OS !== "ios" || !tracking.isAvailable()) {
    throw new Error("Apple tracking permission is unavailable.");
  }
  return tracking;
}

const stateListeners = new Set<() => void>();

// Native only. Without the SDK only the bundled local placement is available.
const controller: AdConsentController | null =
  Platform.OS !== "web" && AdsConsent
    ? createAdConsentController(
        {
          tracking: Platform.OS === "android" ? "android" : {
            read: async () => appleTracking().getTrackingPermissionsAsync(),
            request: async () => appleTracking().requestTrackingPermissionsAsync(),
          },
          gatherConsent: () =>
            AdsConsent.gatherConsent(
              consentRequestOptions(AD_QA_ENABLED, nativeAds?.AdsConsentDebugGeography?.EEA),
            ),
          getConsentInfo: () => AdsConsent.getConsentInfo(),
          getGdprApplies: () => AdsConsent.getGdprApplies(),
          getTCString: () => AdsConsent.getTCString(),
          getPurposeConsents: () => AdsConsent.getPurposeConsents(),
          getPurposeLegitimateInterests: () => AdsConsent.getPurposeLegitimateInterests(),
          getTCModel: () => AdsConsent.getTCModel(),
          showPrivacyOptionsForm: () => AdsConsent.showPrivacyOptionsForm(),
          initializeSdk: async () => {
            if (!MobileAds) throw new Error("Google Mobile Ads SDK is unavailable.");
            await MobileAds().initialize();
          },
        },
        () => stateListeners.forEach((l) => l()),
      )
    : null;

function subscribe(listener: () => void) {
  stateListeners.add(listener);
  return () => {
    stateListeners.delete(listener);
  };
}

function useConsentState<K extends keyof AdConsentState>(key: K, fallback: AdConsentState[K]) {
  return useSyncExternalStore(subscribe, () => controller?.getState()[key] ?? fallback, () => fallback);
}

/**
 * True once a confirmed-free account has Google consent, iOS permission where applicable, and
 * the SDK started.
 */
export function useAdsReady() {
  return useConsentState("adsReady", false);
}

export function useLocalAdReady() {
  return useConsentState("localReady", Platform.OS !== "web" && !controller);
}

/**
 * True when the user is in a region (EEA, UK, Switzerland) where Google
 * requires an in-app way to change ad consent. Settings shows the entry then.
 */
export function usePrivacyOptionsRequired() {
  return useConsentState("privacyOptionsRequired", false);
}

/** Re-opens Google's consent form so the user can change or withdraw ad consent. */
export async function showAdPrivacyOptions(): Promise<void> {
  if (!controller) return;
  // A changed choice can turn ad requests on or off for this session.
  await controller.showPrivacyOptions();
}

/**
 * Gathers ad consent and starts the SDK once the account is confirmed free.
 * Paid accounts and accounts whose status is still loading or failed never
 * see the consent form or start the SDK; a change back hides ads at once.
 */
export function useConsent(canShowAds: boolean) {
  useEffect(() => {
    if (!controller) return;
    const subscription = Platform.OS === "ios"
      ? AppState.addEventListener("change", (state) => { void controller.setAppState(state); })
      : undefined;
    if (subscription) void controller.setAppState(AppState.currentState);
    void controller.setFreeAccount(canShowAds);
    return () => {
      subscription?.remove();
      void controller.setFreeAccount(false);
    };
  }, [canShowAds]);
}

/** Open Google's native ad diagnostics overlay in development builds. */
export async function openAdInspector(): Promise<void> {
  if (!__DEV__ || Platform.OS === "web" || !MobileAds) {
    throw new Error("Ad Inspector is only available in native development builds.");
  }
  if (!controller?.getState().adsReady) {
    throw new Error("Wait for a free account and a completed ad consent check.");
  }
  await MobileAds().openAdInspector();
}

/** Invalidate pending SDK work before discarding the QA device's choice. */
export function resetQaConsent() {
  if (!AD_QA_ENABLED || !controller) return;
  void controller.setFreeAccount(false);
  AdsConsent?.reset();
}

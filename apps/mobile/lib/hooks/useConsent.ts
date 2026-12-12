/**
 * GDPR consent management for Google Mobile Ads.
 * Required for EU users before showing personalized ads.
 * Uses Google's User Messaging Platform (UMP) SDK bundled with react-native-google-mobile-ads.
 * The rules for when banners may load live in adConsentController.
 */
import { useEffect, useSyncExternalStore } from "react";
import { Platform } from "react-native";
import { consentRequestOptions } from "@/lib/utils/consentOptions";
import {
  createAdConsentController,
  type AdConsentController,
  type AdConsentState,
} from "@/lib/utils/adConsentController";

let MobileAds: any = null;
let AdsConsent: any = null;
let AdsConsentDebugGeography: any = null;

if (Platform.OS !== "web") {
  try {
    const ads = require("react-native-google-mobile-ads");
    MobileAds = ads.default ?? ads.MobileAds;
    AdsConsent = ads.AdsConsent;
    AdsConsentDebugGeography = ads.AdsConsentDebugGeography;
  } catch {}
}

// QA builds (EXPO_PUBLIC_ADMOB_QA=true) pretend to be in the EEA so the
// consent form, the decline path and the privacy options entry can be tested
// from anywhere. Store builds leave it unset and use the real location.
const QA_CONSENT_DEBUG = process.env.EXPO_PUBLIC_ADMOB_QA === "true";

const stateListeners = new Set<() => void>();

// Native only. Without the SDK module nothing may load, so ads stay off.
const controller: AdConsentController | null =
  Platform.OS !== "web" && AdsConsent
    ? createAdConsentController(
        {
          gatherConsent: () =>
            AdsConsent.gatherConsent(
              consentRequestOptions(QA_CONSENT_DEBUG, AdsConsentDebugGeography?.EEA),
            ),
          getConsentInfo: () => AdsConsent.getConsentInfo(),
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
 * True once a confirmed-free account has UMP permission to request ads and
 * the SDK started. Web stays true because AdSense does not use this gate.
 */
export function useAdsReady() {
  return useConsentState("adsReady", Platform.OS === "web");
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
    void controller?.setFreeAccount(canShowAds);
    return () => { void controller?.setFreeAccount(false); };
  }, [canShowAds]);
}

/** Open Google's native ad diagnostics overlay in development builds. */
export async function openAdInspector(): Promise<void> {
  if (!__DEV__ || Platform.OS === "web" || !MobileAds) {
    throw new Error("Ad Inspector is only available in native development builds.");
  }
  const ads = MobileAds();
  await ads.initialize();
  await ads.openAdInspector();
}

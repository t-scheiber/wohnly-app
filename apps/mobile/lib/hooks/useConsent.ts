/**
 * GDPR consent management for Google Mobile Ads.
 * Required for EU users before showing personalized ads.
 * Uses Google's User Messaging Platform (UMP) SDK bundled with react-native-google-mobile-ads.
 */
import { useState, useEffect } from "react";
import { Platform } from "react-native";
import { consentRequestOptions } from "@/lib/utils/consentOptions";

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


let adsReady = false;
const readyListeners = new Set<(v: boolean) => void>();
function setAdsReady(value: boolean) {
  adsReady = value;
  readyListeners.forEach((l) => l(value));
}

let sdkStarted = false;
/**
 * Google's rule: request ads only when UMP says canRequestAds. A user who
 * declines in the EEA still gets canRequestAds (non-personalized or limited
 * ads); the SDK reads their TCF choices itself, so no extra flag is needed.
 */
async function startAdsIfAllowed() {
  let canRequestAds = true;
  try {
    const info = await AdsConsent.getConsentInfo();
    canRequestAds = info?.canRequestAds !== false;
    setPrivacyOptionsRequired(info?.privacyOptionsRequirementStatus === "REQUIRED");
  } catch {
    // No consent info (offline): UMP falls back to the last session's state.
  }
  if (!canRequestAds) {
    setAdsReady(false);
    return;
  }
  if (!sdkStarted) {
    try {
      if (MobileAds) await MobileAds().initialize();
      sdkStarted = true;
    } catch {}
  }
  setAdsReady(true);
}

/** True once consent was gathered and the SDK started, so banners may load. */
export function useAdsReady() {
  const [ready, setReady] = useState(adsReady || Platform.OS === "web" || !AdsConsent);
  useEffect(() => {
    readyListeners.add(setReady);
    return () => {
      readyListeners.delete(setReady);
    };
  }, []);
  return ready;
}

let privacyOptionsRequired = false;
const listeners = new Set<(v: boolean) => void>();
function setPrivacyOptionsRequired(value: boolean) {
  privacyOptionsRequired = value;
  listeners.forEach((l) => l(value));
}

/**
 * True when the user is in a region (EEA, UK, Switzerland) where Google
 * requires an in-app way to change ad consent. Settings shows the entry then.
 */
export function usePrivacyOptionsRequired() {
  const [required, setRequired] = useState(privacyOptionsRequired);
  useEffect(() => {
    listeners.add(setRequired);
    return () => {
      listeners.delete(setRequired);
    };
  }, []);
  return required;
}

/** Re-opens Google's consent form so the user can change or withdraw ad consent. */
export async function showAdPrivacyOptions(): Promise<void> {
  if (!AdsConsent) return;
  await AdsConsent.showPrivacyOptionsForm();
  // A changed choice can turn ad requests on or off for this session.
  await startAdsIfAllowed();
}

export function useConsent() {
  const [consentReady, setConsentReady] = useState(
    Platform.OS === "web" || !AdsConsent,
  );

  useEffect(() => {
    if (Platform.OS === "web" || !AdsConsent) {
      return;
    }

    (async () => {
      try {
        // Google's order: gather consent first (UMP shows the form only where
        // it is required, e.g. the EEA), then start the SDK and load ads.
        await AdsConsent.gatherConsent(
          consentRequestOptions(QA_CONSENT_DEBUG, AdsConsentDebugGeography?.EEA),
        );
      } catch {
        // Consent lookup failed (offline). UMP keeps the previous session's choice.
      }
      await startAdsIfAllowed();
      setConsentReady(true);
    })();
  }, []);

  return { consentReady };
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

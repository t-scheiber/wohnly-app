/**
 * AdMob QA screen: loads the production banner unit without sign-in and reports
 * the SDK result, so an agent can verify the ads integration in a simulator.
 *
 * Only active when the bundle was built with EXPO_PUBLIC_ADMOB_QA=true. Store
 * builds leave it unset, so the route stays behind sign-in and renders nothing.
 * Simulators are AdMob test devices, so the production unit returns a test ad.
 *
 * Open with: wohnly://admob-qa
 * Result line in the device log: ADMOB_QA {"app":"wohnly","format":"banner",...}
 */
import { useEffect, useState } from "react";
import { Platform, Pressable, ScrollView, Text, View } from "react-native";
import { Redirect } from "expo-router";
import { AD_UNIT_IDS } from "@/components/common/AdBanner";

const QA_ENABLED = process.env.EXPO_PUBLIC_ADMOB_QA === "true";

let ads: any = null;
if (Platform.OS !== "web") {
  try {
    ads = require("react-native-google-mobile-ads");
  } catch {}
}

type Result = {
  app: "wohnly";
  format: "banner";
  unitId: string;
  status: "loading" | "loaded" | "failed";
  code?: string;
  message?: string;
  consent?:
    | {
        update?: "ok" | "failed";
        updateError?: string;
        geography?: "EEA";
        status?: string;
        canRequestAds?: boolean;
        formAvailable?: boolean;
        privacyOptions?: string;
        selectPersonalisedAds?: boolean;
        storeAndAccessInformationOnDevice?: boolean;
      }
    | { error: string };
};

function report(result: Result) {
  const line = `ADMOB_QA ${JSON.stringify(result)}`;
  // Release builds forward console.warn/error to the native log; the checker reads both.
  if (result.status === "failed") console.error(line);
  else console.warn(line);
}

export default function AdMobQaScreen() {
  const unitId = AD_UNIT_IDS.ios;
  const [result, setResult] = useState<Result>({ app: "wohnly", format: "banner", unitId, status: "loading" });
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!QA_ENABLED || !ads) return;
    (async () => {
      let consent: Result["consent"];
      try {
        await ads.default().initialize();
        // Ask Google for the current consent requirements, as if the device were in
        // the EEA (simulators are UMP debug devices). formAvailable shows whether a
        // GDPR message is published for this app. Fall back to the stored state.
        let update: "ok" | "failed" = "ok";
        let updateError: string | undefined;
        let info;
        try {
          info = await ads.AdsConsent.requestInfoUpdate({ debugGeography: ads.AdsConsentDebugGeography.EEA });
        } catch (e) {
          update = "failed";
          updateError = String((e as Error)?.message ?? e);
          info = await ads.AdsConsent.getConsentInfo();
        }
        // The TCF choices show whether personalized ads are allowed.
        const choices = await ads.AdsConsent.getUserChoices().catch(() => null);
        consent = {
          update,
          updateError,
          geography: "EEA",
          status: String(info.status),
          canRequestAds: info.canRequestAds,
          formAvailable: info.isConsentFormAvailable,
          privacyOptions: String(info.privacyOptionsRequirementStatus),
          selectPersonalisedAds: choices?.selectPersonalisedAds,
          storeAndAccessInformationOnDevice: choices?.storeAndAccessInformationOnDevice,
        };
      } catch (e) {
        consent = { error: String((e as Error)?.message ?? e) };
      }
      setResult((r) => ({ ...r, consent }));
      setReady(true);
    })();
  }, []);

  // Store builds: a signed-in user who opens wohnly://admob-qa lands on Home
  // instead of a header-less debug page with no way back.
  if (!QA_ENABLED) return <Redirect href="/(app)/(dashboard)" />;

  if (Platform.OS === "web" || !ads) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24 }}>
        <Text>Not available in this build.</Text>
      </View>
    );
  }

  const { BannerAd, BannerAdSize } = ads;
  const finish = (next: Partial<Result>) => {
    setResult((r) => {
      const merged = { ...r, ...next } as Result;
      report(merged);
      return merged;
    });
  };

  return (
    <ScrollView contentContainerStyle={{ padding: 24, paddingTop: 80, gap: 16 }}>
      <Text style={{ fontSize: 22, fontWeight: "600" }}>AdMob QA</Text>
      <Text selectable>Banner unit: {unitId}</Text>
      <Text testID="admob-qa-banner-status" accessibilityLabel={`ADMOB_QA banner ${result.status}`} selectable>
        Banner: {result.status}
        {result.code ? ` (${result.code}: ${result.message})` : ""}
      </Text>
      <Text selectable testID="admob-qa-consent">Consent: {JSON.stringify(result.consent ?? "checking")}</Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          // Clears the stored UMP choice so the next launch shows the form again.
          ads.AdsConsent.reset();
          setResult((r) => ({ ...r, consent: { status: "reset, relaunch the app" } }));
        }}
        style={{ alignSelf: "flex-start", minHeight: 44, justifyContent: "center", paddingHorizontal: 12, borderRadius: 8, borderWidth: 1 }}
      >
        <Text>Reset consent</Text>
      </Pressable>
      {ready ? (
        <View style={{ alignItems: "center" }}>
          <BannerAd
            unitId={unitId}
            size={BannerAdSize.ANCHORED_ADAPTIVE_BANNER}
            onAdLoaded={() => finish({ status: "loaded" })}
            onAdFailedToLoad={(error: any) =>
              finish({ status: "failed", code: String(error?.code ?? "unknown"), message: String(error?.message ?? error) })
            }
          />
        </View>
      ) : null}
    </ScrollView>
  );
}

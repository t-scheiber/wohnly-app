/** Open wohnly://admob-qa in an EXPO_PUBLIC_ADMOB_QA=true native build.
 * AuthGate owns the same consent flow used by the app. This screen can only
 * display the platform's demo banner, even in a release-mode QA build.
 */
import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { Redirect } from "expo-router";
import { authClient } from "@/lib/auth/client";
import { bannerRequestOptions } from "@/lib/utils/bannerConsent";
import { usePro } from "@/lib/hooks/usePro";
import {
  resetQaConsent, showAdPrivacyOptions, useAdsReady, usePrivacyOptionsRequired,
} from "@/lib/hooks/useConsent";
import { AD_QA_ENABLED, bannerId, nativeAds } from "@/lib/ads";

type DemoProps = { sdk: NonNullable<typeof nativeAds>; unitId: string };

export default function AdMobQaScreen() {
  if (!AD_QA_ENABLED) return <Redirect href="/(app)/(dashboard)" />;
  if (!nativeAds?.BannerAd || !nativeAds.AdsConsent || !bannerId) {
    return <Text accessibilityLabel="ADMOB_QA banner failed">No verified demo banner available.</Text>;
  }
  return <Demo sdk={nativeAds} unitId={bannerId} />;
}

function Demo({ sdk, unitId }: DemoProps) {
  const { data: session, isPending, error } = authClient.useSession();
  const { canShowAds } = usePro();
  const ready = useAdsReady();
  const required = usePrivacyOptionsRequired();
  const [reset, setReset] = useState(false);
  const [changing, setChanging] = useState(false);
  const [message, setMessage] = useState("");
  const [consent, setConsent] = useState("checking");
  const eligible = !isPending && !error && (session === null || canShowAds);
  const show = eligible && ready && !changing && !reset;

  useEffect(() => {
    if (!eligible || changing || reset) return;
    let active = true;
    async function readConsent() {
      const info = await sdk.AdsConsent.getConsentInfo();
      const choices = await sdk.AdsConsent.getUserChoices().catch(() => null);
      if (active) setConsent(JSON.stringify({
        status: info.status,
        canRequestAds: info.canRequestAds,
        formAvailable: info.isConsentFormAvailable,
        privacyOptions: info.privacyOptionsRequirementStatus,
        selectPersonalisedAds: choices?.selectPersonalisedAds,
        storeAndAccessInformationOnDevice: choices?.storeAndAccessInformationOnDevice,
      }));
    }
    void readConsent().catch(() => { if (active) setConsent("unavailable"); });
    return () => { active = false; };
  }, [sdk, eligible, ready, required, changing, reset]);

  async function changeChoice() {
    setChanging(true);
    setMessage("");
    try {
      await showAdPrivacyOptions();
    } catch {
      setMessage("Unable to open privacy options. Try again.");
    } finally {
      setChanging(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 24, paddingTop: 80, gap: 16 }}>
      <Text style={{ fontSize: 22, fontWeight: "600" }}>AdMob QA</Text>
      <Text selectable>Demo unit: {unitId}</Text>
      <Text selectable testID="admob-qa-consent">
        Consent: {reset ? "reset, relaunch the app" : eligible ? consent : "account ineligible or unconfirmed"}
      </Text>
      {eligible && required && !reset && (
        <Pressable accessibilityRole="button" disabled={changing} onPress={changeChoice} style={{ minHeight: 44 }}>
          <Text>Ad privacy choices</Text>
        </Pressable>
      )}
      {message ? <Text>{message}</Text> : null}
      {show ? <DemoBanner sdk={sdk} unitId={unitId} /> : (
        <Text testID="admob-qa-banner-status" accessibilityLabel="ADMOB_QA banner blocked">Banner: blocked</Text>
      )}
      {eligible && (ready || required) && !reset && !changing && (
        <Pressable accessibilityRole="button" style={{ minHeight: 44 }} onPress={() => {
          resetQaConsent();
          setReset(true);
        }}>
          <Text>Reset consent</Text>
        </Pressable>
      )}
    </ScrollView>
  );
}

function DemoBanner({ sdk, unitId }: DemoProps) {
  const [status, setStatus] = useState("loading");
  const [failure, setFailure] = useState("");
  const { BannerAd, BannerAdSize } = sdk;
  return (
    <View style={{ alignItems: "center" }}>
      <Text testID="admob-qa-banner-status" accessibilityLabel={`ADMOB_QA banner ${status}`} selectable>
        Banner: {status} {failure}
      </Text>
      <BannerAd
        unitId={unitId}
        requestOptions={bannerRequestOptions}
        size={BannerAdSize.ANCHORED_ADAPTIVE_BANNER}
        onAdLoaded={() => { setStatus("loaded"); setFailure(""); }}
        onAdFailedToLoad={(error) => { setStatus("failed"); setFailure(error.message); }}
      />
    </View>
  );
}

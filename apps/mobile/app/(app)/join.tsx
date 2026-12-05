import { useEffect, useRef, useState } from "react";
import { View, Text } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { useTranslation } from "react-i18next";
import { TITLE_MAX_FONT_SCALE } from "@/constants/typography";
import { authClient } from "@/lib/auth/client";
import { useHousehold } from "@/lib/hooks/useHousehold";
import { extractJoinCode } from "@/lib/household/joinCode";
import { clearPendingJoinCode, savePendingJoinCode } from "@/lib/household/pendingJoinCode";
import { HouseholdOnboarding } from "@/components/household/HouseholdOnboarding";
import { Button } from "@/components/ui/Button";
import { ScreenView } from "@/components/ui/ScreenView";
import { Spinner } from "@/components/ui/Spinner";

/**
 * Target of wohnly.app/join?code=X and wohnly://join?code=X. Joining uses the
 * same code flow as the household onboarding (POST /api/households/join with
 * this device's keys, then an owner approval when the invite has no matching
 * email), with the code already filled in.
 */
export default function JoinScreen() {
  const { t } = useTranslation();
  const colorScheme = useColorScheme() ?? "light";
  const colors = Colors[colorScheme];
  const router = useRouter();
  const params = useLocalSearchParams<{ code?: string | string[] }>();
  const code = extractJoinCode(params.code);
  const { data: session, isPending: sessionPending } = authClient.useSession();
  const household = useHousehold();

  // Signed out: the auth gate sends the user to sign-in and the link's code
  // would be lost, so keep it for the onboarding after sign-in.
  useEffect(() => {
    if (!code || sessionPending || session) return;
    void savePendingJoinCode(code);
  }, [code, session, sessionPending]);

  // Decide once whether the user arrived without a household. If they did,
  // a household showing up later means the join worked.
  const [arrivedWithoutHousehold, setArrivedWithoutHousehold] = useState<boolean | null>(null);
  if (arrivedWithoutHousehold === null && household.data) {
    setArrivedWithoutHousehold(!household.data.hasHousehold);
  }

  const redirected = useRef(false);
  useEffect(() => {
    if (redirected.current) return;
    if (arrivedWithoutHousehold && household.data?.hasHousehold) {
      redirected.current = true;
      router.replace("/(app)/(dashboard)");
    }
  }, [arrivedWithoutHousehold, household.data?.hasHousehold, router]);

  // The link is handled here, so a saved copy must not reopen it later.
  useEffect(() => {
    if (session && code) void clearPendingJoinCode();
  }, [session, code]);

  const goHome = () => router.replace("/(app)/(dashboard)");

  if (!session || household.isLoading) {
    return <Spinner fullScreen />;
  }

  const message = (title: string, body: string) => (
    <ScreenView style={{ backgroundColor: colors.background }} edges={["top"]}>
      <View
        style={{
          flex: 1,
          justifyContent: "center",
          padding: 24,
          width: "100%",
          maxWidth: 560,
          alignSelf: "center",
          gap: 12,
        }}
      >
        <Text
          maxFontSizeMultiplier={TITLE_MAX_FONT_SCALE}
          accessibilityRole="header"
          style={{ fontSize: 24, fontWeight: "bold", color: colors.text, textAlign: "center" }}
        >
          {title}
        </Text>
        <Text style={{ fontSize: 16, lineHeight: 22, color: colors.textSecondary, textAlign: "center" }}>
          {body}
        </Text>
        <Button onPress={goHome} style={{ marginTop: 12 }}>
          {t("join.goHome", "Go to home")}
        </Button>
      </View>
    </ScreenView>
  );

  if (household.isError && !household.data) {
    return message(
      t("join.failed", "Failed to join household"),
      t("dashboard.loadError", "We could not load your household. Check your connection and try again."),
    );
  }

  if (arrivedWithoutHousehold === false) {
    return message(
      t("join.alreadyInHouseholdTitle", "You're already in a household"),
      t("join.alreadyInHouseholdBody", {
        defaultValue: "You're a member of {{name}}. To join another household, leave this one first in Settings.",
        name: household.data?.name ?? "",
      }),
    );
  }

  if (!code) {
    return message(
      t("join.failed", "Failed to join household"),
      t("join.noCode", "No invite code provided"),
    );
  }

  return (
    <ScreenView style={{ backgroundColor: colors.background }} edges={["top"]}>
      <HouseholdOnboarding initialJoinCode={code} onFinished={goHome} />
    </ScreenView>
  );
}

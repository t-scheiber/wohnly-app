import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { WaitingScreen } from "@/components/access/WaitingScreen";
import { AppModal } from "@/components/ui/AppModal";
import { Button } from "@/components/ui/Button";
import { ScreenView } from "@/components/ui/ScreenView";
import { Colors } from "@/constants/Colors";
import { requestDeviceEnrollment } from "@/lib/crypto/e2ee-setup";
import type { DeviceLink } from "@/lib/hooks/useDeviceLink";
import { useTheme } from "@/lib/hooks/useTheme";
import { Alert } from "@/lib/utils/alert";

/**
 * Shown to a member whose device can't open the household yet, for example
 * after signing in on a second device or after this one was removed.
 */
export function DeviceLinkCard({
  householdId,
  link,
  recheck,
}: {
  householdId: string;
  link: DeviceLink;
  recheck: () => Promise<{ data?: DeviceLink }>;
}) {
  const { t } = useTranslation();
  const { colorScheme } = useTheme();
  const colors = Colors[colorScheme];
  const [busy, setBusy] = useState(false);
  const [request, setRequest] = useState<{ id: string; verificationCode: string } | null>(null);
  if (link === "ready" && !request) return null;

  const start = async () => {
    setBusy(true);
    try {
      const latest = (await recheck()).data;
      if (latest === "unlinked") setRequest(await requestDeviceEnrollment(householdId));
    } catch (err: unknown) {
      Alert.alert(t("common.error"), err instanceof Error ? err.message : t("household.linkDeviceFailed"));
    } finally {
      setBusy(false);
    }
  };

  const close = () => {
    setRequest(null);
    void recheck();
  };

  const syncing = link === "syncing";
  return (
    <>
      {link !== "ready" && (
        <View style={[styles.card, { backgroundColor: colors.primary + "10", borderColor: colors.primary + "30" }]}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
            {t(syncing ? "access.waiting.stalledHeading" : "household.linkDevice")}
          </Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>
            {t(syncing ? "access.waiting.stalledBody" : "household.linkDeviceDescription")}
          </Text>
          <Button onPress={start} loading={busy}>
            {t(syncing ? "common.retry" : "household.linkDevice")}
          </Button>
        </View>
      )}
      <AppModal visible={!!request} animationType="slide" onRequestClose={close}>
        <ScreenView style={{ backgroundColor: colors.background }}>
          {request && (
            <WaitingScreen
              requestId={request.id}
              verificationCode={request.verificationCode}
              householdIdHint={householdId}
              onContinue={close}
              onCancel={close}
            />
          )}
        </ScreenView>
      </AppModal>
    </>
  );
}

const styles = StyleSheet.create({
  card: { padding: 16, borderRadius: 12, borderWidth: 1, gap: 10, marginBottom: 16 },
  title: { fontSize: 16, fontWeight: "600" },
  body: { fontSize: 14, lineHeight: 20 },
});

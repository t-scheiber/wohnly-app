import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { AppModal } from "@/components/ui/AppModal";
import { Button } from "@/components/ui/Button";
import { DatePicker } from "@/components/ui/DatePicker";
import { Colors } from "@/constants/Colors";
import { TITLE_MAX_FONT_SCALE } from "@/constants/typography";
import { useTheme } from "@/lib/hooks/useTheme";
import { useSetBreakMode } from "@/lib/api/queries";
import {
  breakStatus,
  validateBreakRange,
  type BreakModeState,
} from "@/lib/household/breakMode";

/**
 * Start, change or end the household's break from chores
 * (PATCH /api/households/break-mode). Any member may do this.
 */
export function BreakModeModal({
  visible,
  breakMode,
  onClose,
}: {
  visible: boolean;
  breakMode: BreakModeState;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { colorScheme } = useTheme();
  const colors = Colors[colorScheme];
  const setBreakMode = useSetBreakMode();

  const status = breakStatus(breakMode);
  const hasBreak = status.kind !== "off";

  const [start, setStart] = useState<Date | undefined>(undefined);
  const [end, setEnd] = useState<Date | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  // Fill the form each time the modal opens (render-time state adjustment).
  const [wasVisible, setWasVisible] = useState(false);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setStart(status.kind !== "off" ? status.start : new Date());
      setEnd(status.kind !== "off" && status.end ? status.end : undefined);
      setError(null);
    }
  }

  const errorText = (code: "missingDates" | "endBeforeStart" | "endInPast") => {
    switch (code) {
      case "missingDates":
        return t("breakMode.errorMissingDates", "Pick a start date and an end date.");
      case "endBeforeStart":
        return t("breakMode.errorEndBeforeStart", "The end date can't be before the start date.");
      case "endInPast":
        return t("breakMode.errorEndInPast", "The end date has already passed.");
    }
  };

  const saveFailed = (err: unknown) =>
    setError(
      err instanceof Error && err.message
        ? err.message
        : t("breakMode.saveFailed", "The break could not be saved. Try again."),
    );

  const handleSave = () => {
    const result = validateBreakRange(start, end);
    if (!result.ok) {
      setError(errorText(result.error));
      return;
    }
    setError(null);
    setBreakMode.mutate(
      { start: result.start, end: result.end },
      { onSuccess: onClose, onError: saveFailed },
    );
  };

  const handleEnd = () => {
    setError(null);
    setBreakMode.mutate({ start: null, end: null }, { onSuccess: onClose, onError: saveFailed });
  };

  const busy = setBreakMode.isPending;
  const endingBreak = busy && setBreakMode.variables?.start === null;

  return (
    <AppModal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!busy) onClose();
      }}
    >
      <Pressable
        onPress={() => {
          if (!busy) onClose();
        }}
        accessible={false}
        style={styles.backdrop}
      >
        <Pressable
          onPress={() => {}}
          accessible={false}
          style={[styles.sheet, { backgroundColor: colors.card }]}
        >
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20 }}>
            <Text
              maxFontSizeMultiplier={TITLE_MAX_FONT_SCALE}
              accessibilityRole="header"
              style={[styles.title, { color: colors.text }]}
            >
              {t("breakMode.title", "Break from chores")}
            </Text>
            <Text style={[styles.body, { color: colors.textSecondary }]}>
              {t(
                "breakMode.description",
                "Pause chores for everyone, for example while you're away.",
              )}
            </Text>

            <DatePicker
              label={t("breakMode.startLabel", "First day")}
              value={start}
              onChange={(d) => {
                setStart(d);
                setError(null);
              }}
            />
            <DatePicker
              label={t("breakMode.endLabel", "Last day")}
              value={end}
              minimumDate={start}
              placeholder={t("breakMode.endPlaceholder", "Pick the last day")}
              onChange={(d) => {
                setEnd(d);
                setError(null);
              }}
            />

            {error && (
              <Text
                accessibilityRole="alert"
                accessibilityLiveRegion="polite"
                style={[styles.error, { color: colors.destructive }]}
              >
                {error}
              </Text>
            )}

            <View style={{ gap: 10, marginTop: 8 }}>
              <Button onPress={handleSave} loading={busy && !endingBreak} disabled={busy}>
                {hasBreak
                  ? t("breakMode.saveDates", "Save dates")
                  : t("breakMode.start", "Start break")}
              </Button>
              {hasBreak && (
                <Button
                  variant="outline"
                  onPress={handleEnd}
                  loading={endingBreak}
                  disabled={busy}
                >
                  {status.kind === "active"
                    ? t("breakMode.endNow", "End break now")
                    : t("breakMode.cancelPlanned", "Cancel planned break")}
                </Button>
              )}
              <Button variant="ghost" onPress={onClose} disabled={busy}>
                {t("common.cancel")}
              </Button>
            </View>
          </ScrollView>
        </Pressable>
      </Pressable>
    </AppModal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.4)",
    justifyContent: "center",
    alignItems: "center",
  },
  sheet: { borderRadius: 16, width: "90%", maxWidth: 440, maxHeight: "85%", overflow: "hidden" },
  title: { fontSize: 18, fontWeight: "700", marginBottom: 8 },
  body: { fontSize: 15, lineHeight: 21, marginBottom: 16 },
  error: { fontSize: 14, marginBottom: 8 },
});

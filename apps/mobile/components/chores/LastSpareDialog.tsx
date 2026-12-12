import { View, Text, Pressable, ScrollView, StyleSheet } from "react-native";
import { useTranslation } from "react-i18next";
import { AppModal } from "@/components/ui/AppModal";
import { Button } from "@/components/ui/Button";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";

interface Props {
  /** Restock item name; the dialog is hidden while null. */
  itemName: string | null;
  busy?: boolean;
  onAnswer: (lastSpare: boolean) => void;
  onCancel: () => void;
}

/**
 * Asked when someone completes a chore with restock turned on, e.g. a filter
 * change. Either answer marks the chore done; only "yes" adds the item.
 *
 * The backdrop and the card are siblings. Nesting the card inside a pressable
 * backdrop put the answer buttons inside another button, which is invalid
 * HTML on web (hydration error) and hides them from VoiceOver on iOS. The
 * scroll view keeps every button reachable with long item names, large text
 * or a short screen.
 *
 * Tapping the backdrop still dismisses, but it is decorative to assistive
 * technology and keyboard focus. The card covers its centre, so the visible
 * Cancel button in the card is the accessible way out.
 */
export function LastSpareDialog({ itemName, busy, onAnswer, onCancel }: Props) {
  const colors = Colors[useColorScheme() ?? "light"];
  const { t } = useTranslation();

  return (
    <AppModal visible={itemName !== null} transparent animationType="fade" onRequestClose={onCancel}>
      <ScrollView
        style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)" }}
        contentContainerStyle={{ flexGrow: 1, justifyContent: "center", padding: 24 }}
        keyboardShouldPersistTaps="handled"
      >
        <Pressable
          onPress={onCancel}
          accessible={false}
          focusable={false}
          importantForAccessibility="no"
          accessibilityElementsHidden
          aria-hidden
          style={StyleSheet.absoluteFill}
        />
        <View
          style={{ backgroundColor: colors.card, borderRadius: 18, padding: 20, gap: 12, maxWidth: 420, width: "100%", alignSelf: "center" }}
        >
          <Text style={{ fontSize: 18, fontWeight: "700", color: colors.text }} accessibilityRole="header">
            {t("chorePlanning.lastSpareTitle")}
          </Text>
          <Text style={{ fontSize: 15, color: colors.textSecondary, lineHeight: 21 }}>
            {t("chorePlanning.lastSpareBody", { item: itemName ?? "" })}
          </Text>
          <View style={{ gap: 8, marginTop: 4 }}>
            <Button onPress={() => onAnswer(true)} loading={busy} disabled={busy}>
              {t("chorePlanning.lastSpareYes")}
            </Button>
            <Button variant="outline" onPress={() => onAnswer(false)} disabled={busy}>
              {t("chorePlanning.lastSpareNo")}
            </Button>
            <Button variant="ghost" onPress={onCancel}>
              {t("common.cancel")}
            </Button>
          </View>
        </View>
      </ScrollView>
    </AppModal>
  );
}

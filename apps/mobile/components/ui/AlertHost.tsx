import { useSyncExternalStore } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { Colors } from "@/constants/Colors";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { closeAlert, currentAlert, subscribeToAlerts } from "@/lib/utils/alert";
import { AppModal } from "./AppModal";
import { Button } from "./Button";

/** Shows the messages sent through lib/utils/alert on web and desktop. */
export function AlertHost() {
  const item = useSyncExternalStore(subscribeToAlerts, currentAlert, () => null);
  const colors = Colors[useColorScheme() ?? "light"];
  const { t } = useTranslation();
  if (!item) return null;

  const buttons = item.buttons.length > 0 ? item.buttons : [{ text: t("common.ok", "OK") }];
  const cancel = buttons.find((b) => b.style === "cancel") ?? (buttons.length === 1 ? buttons[0] : undefined);

  return (
    // The key mounts a fresh modal per message, which puts it above any sheet
    // that is already open.
    <AppModal
      key={item.id}
      visible
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (cancel) closeAlert(item.id, cancel);
      }}
    >
      <View style={styles.backdrop}>
        <View
          accessibilityRole="alert"
          accessibilityLabel={item.title}
          style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}
        >
          <Text style={[styles.title, { color: colors.text }]}>{item.title}</Text>
          {!!item.message && (
            <ScrollView style={styles.body}>
              <Text selectable style={[styles.message, { color: colors.textSecondary }]}>{item.message}</Text>
            </ScrollView>
          )}
          <View style={styles.buttons}>
            {buttons.map((button, i) => (
              <Button
                key={i}
                variant={button.style === "destructive" ? "destructive" : button.style === "cancel" ? "secondary" : "primary"}
                onPress={() => closeAlert(item.id, button)}
              >
                {button.text ?? t("common.ok", "OK")}
              </Button>
            ))}
          </View>
        </View>
      </View>
    </AppModal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
    backgroundColor: "rgba(0,0,0,0.5)",
  },
  card: { width: "100%", maxWidth: 420, maxHeight: "90%", borderRadius: 16, borderWidth: 1, padding: 20, gap: 12 },
  title: { fontSize: 18, fontWeight: "700" },
  body: { flexGrow: 0, flexShrink: 1 },
  message: { fontSize: 15, lineHeight: 22 },
  buttons: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 8, marginTop: 4 },
});

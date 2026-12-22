import { useState, useEffect, useCallback } from "react";
import { AppState, Linking, Platform } from "react-native";
import { Alert } from "@/lib/utils/alert";
import i18n from "@/i18n";
import { registerForPushNotifications } from "@/lib/notifications/setup";
import * as Notifications from "expo-notifications";

interface NotificationSettings {
  enabled: boolean;
  toggle: () => Promise<void>;
  loading: boolean;
}

export function useNotificationSettings(): NotificationSettings {
  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (Platform.OS === "web") {
      setLoading(false);
      return;
    }
    const refresh = () =>
      Notifications.getPermissionsAsync().then(({ status }) => {
        setEnabled(status === "granted");
        setLoading(false);
      });
    void refresh();
    // The switch must match reality after the user changes it in iOS Settings.
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void refresh();
    });
    return () => sub.remove();
  }, []);

  const toggle = useCallback(async () => {
    if (Platform.OS === "web") return;

    const openSettingsButtons = [
      { text: i18n.t("common.cancel"), style: "cancel" as const },
      { text: i18n.t("settings.openSystemSettings", "Open Settings"), onPress: () => void Linking.openSettings() },
    ];

    if (enabled) {
      // Apps can't revoke their own permission; send the user to iOS Settings.
      Alert.alert(
        i18n.t("settings.notifications", "Notifications"),
        i18n.t("settings.notificationsDisableHint", "To turn off notifications, open Settings and switch them off for Wohnly."),
        openSettingsButtons,
      );
      return;
    }

    setLoading(true);
    const { status } = await Notifications.requestPermissionsAsync();
    setEnabled(status === "granted");
    if (status === "granted") {
      // Send the token now, so reminders work without restarting the app.
      registerForPushNotifications({ prompt: false }).catch(() => {});
    }
    setLoading(false);

    if (status !== "granted") {
      Alert.alert(
        i18n.t("settings.notificationsOffTitle", "Notifications are off"),
        i18n.t("settings.notificationsOffBody", "To get reminders, open Settings and allow notifications for Wohnly."),
        openSettingsButtons,
      );
    }
  }, [enabled]);

  return { enabled, toggle, loading };
}

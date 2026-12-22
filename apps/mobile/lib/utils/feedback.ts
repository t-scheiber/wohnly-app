import Constants from "expo-constants";
import { Platform } from "react-native";
import i18n from "@/i18n";
import { isTauri } from "@/lib/auth/tauri";
import { Alert } from "@/lib/utils/alert";
import { openUrl } from "@/lib/utils/open-url";

export const SUPPORT_EMAIL = "support@wohnly.app";

function platformName(): string {
  if (Platform.OS === "web") {
    const agent = typeof navigator === "undefined" ? "" : navigator.userAgent;
    return `${isTauri() ? "Desktop" : "Web"} (${agent.slice(0, 160)})`;
  }
  return `${Platform.OS === "ios" ? "iOS" : "Android"} ${Platform.Version}`;
}

/**
 * Opens an email to support. The last lines hold the app version, system and
 * language, and the person can read or delete them before sending.
 */
export async function sendFeedback(): Promise<void> {
  const version = Constants.expoConfig?.version ?? "";
  const body = [
    i18n.t("feedback.prompt"),
    "",
    "",
    "",
    i18n.t("feedback.details"),
    `Wohnly ${version}, ${platformName()}, ${i18n.language}`,
  ].join("\r\n");
  const query = `subject=${encodeURIComponent(i18n.t("feedback.subject"))}&body=${encodeURIComponent(body)}`;
  try {
    await openUrl(`mailto:${SUPPORT_EMAIL}?${query}`);
  } catch {
    Alert.alert(i18n.t("feedback.noMailTitle"), i18n.t("feedback.noMailBody", { email: SUPPORT_EMAIL }));
  }
}

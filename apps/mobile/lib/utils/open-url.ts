import { Linking } from "react-native";
import { isTauri, openInBrowser } from "@/lib/auth/tauri";

/**
 * Opens a web page or an email draft. Rejects when nothing on the device can
 * open it, for example a phone without a mail app.
 */
export async function openUrl(url: string): Promise<void> {
  // The desktop webview ignores mailto links and new windows; the system does not.
  if (isTauri()) await openInBrowser(url);
  else await Linking.openURL(url);
}

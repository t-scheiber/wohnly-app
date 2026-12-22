import { Platform, Share } from "react-native";
import { Alert } from "@/lib/utils/alert";

/** Opens the share sheet. Browsers without one get the text on the clipboard. */
export async function shareText(message: string, copiedText: string): Promise<void> {
  if (Platform.OS !== "web") {
    await Share.share({ message }).catch(() => {});
    return;
  }
  if (typeof navigator === "undefined") return;
  if (navigator.share) {
    try {
      await navigator.share({ text: message });
      return;
    } catch (err) {
      // Closing the sheet is an answer. Anything else falls back to copying.
      if (err instanceof Error && err.name === "AbortError") return;
    }
  }
  try {
    await navigator.clipboard.writeText(message);
    Alert.alert(copiedText);
  } catch {
    Alert.alert(message);
  }
}

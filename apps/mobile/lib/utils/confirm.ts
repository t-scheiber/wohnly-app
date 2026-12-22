import i18n from "@/i18n";
import { Alert } from "@/lib/utils/alert";

/** Asks before an action that can't be undone. Works on every platform. */
export function confirmAction(
  title: string,
  message: string,
  onConfirm: () => void,
  options?: {
    confirmLabel?: string;
    cancelLabel?: string;
    destructive?: boolean;
  }
): void {
  const {
    confirmLabel = i18n.t("common.delete"),
    cancelLabel = i18n.t("common.cancel"),
    destructive = true,
  } = options ?? {};

  Alert.alert(title, message, [
    { text: cancelLabel, style: "cancel" },
    {
      text: confirmLabel,
      style: destructive ? "destructive" : "default",
      onPress: onConfirm,
    },
  ]);
}

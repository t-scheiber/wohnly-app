import { useEffect, useRef } from "react";
import i18n from "@/i18n";
import { getDistributionChannel, isMacTauriAsync, isTauri } from "@/lib/auth/tauri";
import { installDesktopUpdate } from "@/lib/desktop/update";
import { Alert } from "@/lib/utils/alert";
import { openUrl } from "@/lib/utils/open-url";

/**
 * Checks for a newer version when the direct-download desktop app starts and
 * asks before installing it. Does nothing on other platforms.
 */
export function useTauriUpdater() {
  const checked = useRef(false);

  useEffect(() => {
    if (!isTauri() || checked.current) return;
    checked.current = true;

    // Delay the check so the app finishes loading first
    const timer = setTimeout(() => {
      void checkForUpdate();
    }, 3000);
    return () => {
      clearTimeout(timer);
      checked.current = false;
    };
  }, []);
}

async function checkForUpdate() {
  // Store builds are updated only by their store. Windows is only in the
  // Microsoft Store, so direct downloads exist for the Mac alone.
  if ((await getDistributionChannel()) !== "direct" || !(await isMacTauriAsync())) return;

  let accepted = false;
  try {
    await installDesktopUpdate(
      (version) =>
        new Promise((resolve) => {
          Alert.alert(i18n.t("update.title"), i18n.t("update.body", { version }), [
            { text: i18n.t("update.later"), style: "cancel", onPress: () => resolve(false) },
            {
              text: i18n.t("update.now"),
              onPress: () => {
                accepted = true;
                resolve(true);
              },
            },
          ]);
        }),
    );
  } catch (err) {
    console.error("[updater] failed:", err);
    // A failed check on start is not worth a message; a failed install is.
    if (accepted) {
      Alert.alert(i18n.t("common.error"), i18n.t("update.failed"), [
        { text: i18n.t("common.cancel"), style: "cancel" },
        { text: i18n.t("update.download"), onPress: () => void openUrl("https://github.com/t-scheiber/wohnly-app/releases/tag/desktop-latest").catch(() => {}) },
      ]);
    }
  }
}

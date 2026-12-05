import { useCallback } from "react";
import { AppState } from "react-native";
import { useFocusEffect } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";

/** How often an open shared list checks for changes from other members. */
export const LIVE_REFRESH_MS = 5_000;

/**
 * Keeps shared lists current while their screen is open.
 *
 * The native app has no server event stream, so without this another
 * member's new shopping item or todo only appeared after a pull to refresh.
 * While the screen is focused and the app is in the foreground, this refetches
 * the given queries every few seconds and once more when the app comes back
 * to the foreground. It skips a round while a change of your own is still
 * saving, so an optimistic update never flickers back.
 */
export function useLiveRefresh(queryKeys: readonly string[], intervalMs = LIVE_REFRESH_MS) {
  const qc = useQueryClient();
  const keyId = queryKeys.join("|");

  useFocusEffect(
    useCallback(() => {
      const keys = keyId.split("|").filter(Boolean);
      const refresh = () => {
        if (AppState.currentState !== "active") return;
        if (qc.isMutating() > 0) return;
        for (const key of keys) {
          void qc.invalidateQueries({ queryKey: [key], refetchType: "active" });
        }
      };
      refresh();
      const timer = setInterval(refresh, intervalMs);
      const subscription = AppState.addEventListener("change", (state) => {
        if (state === "active") refresh();
      });
      return () => {
        clearInterval(timer);
        subscription.remove();
      };
    }, [qc, keyId, intervalMs]),
  );
}

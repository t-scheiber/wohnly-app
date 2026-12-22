import { useEffect, useState } from "react";
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import * as StoreReview from "expo-store-review";
import { getDistributionChannel, getHostOs, isTauri } from "@/lib/auth/tauri";
import { ratingUrl, recordDone, shouldRequestReview, type RatingHistory } from "./policy";

const STORAGE_KEY = "wohnly_rating";
/** Lets the tick or the closing form finish before the system prompt appears. */
const PROMPT_DELAY_MS = 1500;

/** The store page for this build, or null where it can't be rated. */
export function useRatingUrl(): string | null {
  const [url, setUrl] = useState<string | null>(() => ratingUrl({ os: Platform.OS }));
  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    Promise.all([getDistributionChannel(), getHostOs()])
      .then(([channel, hostOs]) => {
        if (active) setUrl(ratingUrl({ os: Platform.OS, channel, hostOs }));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  return url;
}

/**
 * Call after something was finished and saved. Now and then it asks the system
 * for its own rating prompt. It never throws, because a rating must not get in
 * the way of the task that was just finished.
 */
export async function noteSomethingDone(): Promise<void> {
  if (Platform.OS === "web" || !ratingUrl({ os: Platform.OS })) return;
  try {
    const stored = await AsyncStorage.getItem(STORAGE_KEY);
    const now = Date.now();
    const version = Constants.expoConfig?.version ?? "";
    const history = recordDone(stored ? (JSON.parse(stored) as RatingHistory) : null, now);
    const ask = shouldRequestReview(history, version, now) && (await StoreReview.isAvailableAsync());
    await AsyncStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(ask ? { ...history, done: 0, askedAt: now, askedVersion: version } : history),
    );
    if (ask) setTimeout(() => void StoreReview.requestReview().catch(() => {}), PROMPT_DELAY_MS);
  } catch {}
}

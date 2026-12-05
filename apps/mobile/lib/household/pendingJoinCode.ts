/**
 * Keeps an invite code from a join link while the user signs in. The sign-in
 * redirect drops the link's query string, so the join screen saves the code
 * and the household onboarding picks it up afterwards.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";

const KEY = "wohnly_pending_join_code";
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function savePendingJoinCode(code: string): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify({ code, savedAt: Date.now() }));
  } catch {
    // Best effort: the user can still paste the code by hand.
  }
}

export async function takePendingJoinCode(): Promise<string | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return null;
    await AsyncStorage.removeItem(KEY);
    const parsed = JSON.parse(raw) as { code?: unknown; savedAt?: unknown };
    if (typeof parsed.code !== "string" || typeof parsed.savedAt !== "number") return null;
    if (Date.now() - parsed.savedAt > MAX_AGE_MS) return null;
    return parsed.code;
  } catch {
    return null;
  }
}

export async function clearPendingJoinCode(): Promise<void> {
  try {
    await AsyncStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}

import type { DistributionChannel } from "../auth/tauri";

/**
 * Google opens production, and with it public ratings, only after the closed
 * test. Set this to true in the first update after that.
 */
export const ANDROID_IS_PUBLIC = false;

export interface RatingContext {
  os: string;
  /** Desktop only: how this build was delivered. */
  channel?: DistributionChannel;
  /** Desktop only: `macos` or `windows`. */
  hostOs?: string;
  androidIsPublic?: boolean;
}

/**
 * The page where this build can be rated, or null when there is none. The web
 * app and the Mac download from GitHub have no store page of their own.
 */
export function ratingUrl({
  os,
  channel = "web",
  hostOs = "",
  androidIsPublic = ANDROID_IS_PUBLIC,
}: RatingContext): string | null {
  if (os === "ios") return "https://apps.apple.com/app/id6761035211?action=write-review";
  if (os === "android") return androidIsPublic ? "market://details?id=app.wohnly" : null;
  if (channel === "mac_app_store") return "https://apps.apple.com/app/id6761035211?action=write-review";
  if (channel === "microsoft_store" || (channel === "direct" && hostOs === "windows")) return "https://apps.microsoft.com/detail/9P5JTRSRMJPB";
  return null;
}

export interface RatingHistory {
  /** Finished chores, ticked todos and added expenses since the last request. */
  done: number;
  firstDoneAt: number;
  askedAt?: number;
  askedVersion?: string;
}

const DAY = 24 * 60 * 60 * 1000;
const MIN_DONE = 10;
const MIN_DAYS_OF_USE = 7;
const MIN_DAYS_BETWEEN = 120;

export function recordDone(history: RatingHistory | null, now: number): RatingHistory {
  if (!history) return { done: 1, firstDoneAt: now };
  return { ...history, done: history.done + 1 };
}

/**
 * Apple shows its prompt at most three times a year and decides itself whether
 * it appears, so we ask rarely: after ten finished things, a week of use, once
 * per version and never twice within four months.
 */
export function shouldRequestReview(history: RatingHistory, version: string, now: number): boolean {
  if (history.done < MIN_DONE) return false;
  if (now - history.firstDoneAt < MIN_DAYS_OF_USE * DAY) return false;
  if (history.askedVersion === version) return false;
  return history.askedAt === undefined || now - history.askedAt >= MIN_DAYS_BETWEEN * DAY;
}

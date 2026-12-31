const TIPS_FOR_DAYS = 14;
const DAY = 24 * 60 * 60 * 1000;

/**
 * "steps" while the household isn't set up yet. "tips" for someone who joined
 * a household in use within the last two weeks, so an update never shows the
 * card to people who have used the app for months.
 */
export function gettingStartedMode({
  openSteps,
  memberCount,
  joinedAt,
  now,
}: {
  openSteps: number;
  memberCount: number;
  joinedAt?: string | Date;
  now: number;
}): "steps" | "tips" | null {
  if (openSteps > 0) return "steps";
  if (memberCount < 2 || !joinedAt) return null;
  return now - new Date(joinedAt).getTime() < TIPS_FOR_DAYS * DAY ? "tips" : null;
}

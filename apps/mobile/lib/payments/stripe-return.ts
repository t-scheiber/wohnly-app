import type { UserEntitlements } from "@wohnly/shared";

// A checkout redirect can beat the webhook. Only a fresh response from the
// signed-in user's API can confirm access, never the URL or cached Pro state.
export async function confirmStripeAccess(
  refresh: () => Promise<UserEntitlements>,
  signal: AbortSignal,
  delays = [0, 1000, 2000, 4000, 8000],
) {
  for (const delay of delays) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    if (signal.aborted) return false;
    const access = await refresh().catch(() => null);
    if (signal.aborted) return false;
    if (access?.pro === true && access.provider === "stripe") return true;
  }
  return false;
}

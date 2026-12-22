/** What came of a purchase. "cancelled" is the user's own choice, not an error. */
export type PurchaseOutcome = "purchased" | "cancelled" | "not_active";

/** The store has no product to sell right now, or did not answer. */
export class StoreUnavailableError extends Error {}

/**
 * RevenueCat sets `userCancelled`; the desktop store plugin only sends a message.
 * On Windows "not completed" is what the store reports when the user cancels.
 */
export function isPurchaseCancelled(err: unknown): boolean {
  if (err && typeof err === "object" && (err as { userCancelled?: boolean }).userCancelled) return true;
  const message = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  return /\bpurchase (was )?(cancell?ed|not completed)\b/i.test(message);
}

export const STORE_TIMEOUT_MS = 15_000;

/**
 * The stores sometimes never answer a product request. Give up after a while so
 * the paywall can offer a retry. Never wrap the purchase itself in this.
 */
export function withStoreTimeout<T>(request: Promise<T>, ms = STORE_TIMEOUT_MS): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new StoreUnavailableError("The store did not answer in time")), ms);
    request.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

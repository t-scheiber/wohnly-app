/**
 * The paywall only shows a price the store returned. There is no hard-coded
 * fallback: a fixed amount is wrong in other currencies and storefronts.
 */
export type PaywallPrice =
  | { status: "loading" }
  | { status: "ready"; text: string }
  | { status: "unavailable" };

export function toPaywallPrice(priceString: string | null | undefined): PaywallPrice {
  const text = priceString?.trim();
  return text ? { status: "ready", text } : { status: "unavailable" };
}

/** The buy button names the price only when the store returned one. */
export function paywallCtaLabel(
  price: PaywallPrice,
  t: (key: string, options?: Record<string, unknown>) => string,
): string {
  return price.status === "ready"
    ? t("settings.paywallCta", { price: price.text })
    : t("settings.paywallCtaNoPrice");
}

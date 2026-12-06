import i18next from "i18next";
import { formatCurrency as formatCurrencyIn } from "@wohnly/shared";

// App language codes whose number style differs from what Intl picks for the
// bare code: pt.json is European Portuguese, sr.json is written in Latin script.
const NUMBER_LOCALES: Record<string, string> = { pt: "pt-PT", sr: "sr-Latn" };

/** The locale amounts are formatted in, from the app's current language. */
export function numberLocale(language: string = i18next.language ?? "en"): string {
  return NUMBER_LOCALES[language] ?? language;
}

/**
 * Formats an amount in the app's language, so "1.234,50 €" in German reads
 * "€1,234.50" in English and "1 234,50 €" in French. The shared helper alone
 * defaults to German formatting.
 */
export function formatCurrency(amount: number | string, currency = "EUR", language?: string): string {
  try {
    return formatCurrencyIn(amount, currency, numberLocale(language));
  } catch {
    // An engine without data for this locale falls back to English formatting.
    return formatCurrencyIn(amount, currency, "en");
  }
}

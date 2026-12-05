import i18next from "i18next";

/**
 * Uppercase for section labels. React Native's textTransform: "uppercase"
 * ignores the language on iOS, so Turkish loses the dotted İ ("TÜM EV IŞLERI")
 * and Greek keeps accents that capitals don't carry. Hermes' toLocaleUpperCase
 * isn't guaranteed to honour the locale either, so the two cases are handled
 * here explicitly.
 */
export function upperForLocale(text: string, language: string = i18next.language ?? "en"): string {
  const lang = language.toLowerCase().split(/[-_]/)[0];
  if (lang === "tr" || lang === "az") return text.replace(/i/g, "İ").toUpperCase();
  if (lang === "el") {
    // Greek capitals drop the tonos (and the perispomeni). Dialytika stays.
    return text.normalize("NFD").toUpperCase().replace(/[́͂]/g, "").normalize("NFC");
  }
  return text.toUpperCase();
}

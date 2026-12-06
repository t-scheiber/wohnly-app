/**
 * Hermes ships Intl without PluralRules, so i18next falls back to "one when
 * count is 1, otherwise other". That gets Slavic, Baltic, Romanian and French
 * plurals wrong and never reaches _few or _many keys. This module adds a small
 * Intl.PluralRules for the languages Wohnly ships, used only when the engine
 * has none. Rules are CLDR cardinal rules for whole numbers (the app only
 * pluralises counts); the test compares them with Node's ICU.
 */
export type PluralCategory = "zero" | "one" | "two" | "few" | "many" | "other";

type Rule = (n: number) => PluralCategory;

const oneIfOne: Rule = (n) => (n === 1 ? "one" : "other");
const millionMany = (n: number) => n !== 0 && n % 1_000_000 === 0;
const slavicEast: Rule = (n) => {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return "one";
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return "few";
  return "many";
};
const bcs: Rule = (n) => {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return "one";
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return "few";
  return "other";
};
const czsk: Rule = (n) => (n === 1 ? "one" : n >= 2 && n <= 4 ? "few" : "other");

const RULES: Record<string, { select: Rule; categories: PluralCategory[] }> = {};
function define(langs: string[], select: Rule, categories: PluralCategory[]) {
  for (const l of langs) RULES[l] = { select, categories };
}

define(["en", "de", "nl", "sv", "da", "nb", "no", "fi", "et", "el", "bg", "hu", "tr", "sw", "ta", "te", "mr"], oneIfOne, ["one", "other"]);
define(["ja", "ko", "zh", "th", "id", "ms"], () => "other", ["other"]);
// Vietnamese gained a "one" form for 0 and 1 in CLDR 49.
define(["hi", "bn", "vi"], (n) => (n === 0 || n === 1 ? "one" : "other"), ["one", "other"]);
define(["is"], (n) => (n % 10 === 1 && n % 100 !== 11 ? "one" : "other"), ["one", "other"]);
define(["tl", "fil"], (n) => ([4, 6, 9].includes(n % 10) ? "other" : "one"), ["one", "other"]);
define(["es", "it"], (n) => (n === 1 ? "one" : millionMany(n) ? "many" : "other"), ["one", "many", "other"]);
// "pt" is the CLDR default, Brazilian Portuguese: 0 and 1 are singular.
define(["fr", "pt"], (n) => (n === 0 || n === 1 ? "one" : millionMany(n) ? "many" : "other"), ["one", "many", "other"]);
// European Portuguese, which Wohnly's pt.json is written in: only 1 is singular.
define(["pt-pt"], (n) => (n === 1 ? "one" : millionMany(n) ? "many" : "other"), ["one", "many", "other"]);
define(["ro"], (n) => {
  if (n === 1) return "one";
  const m100 = n % 100;
  return n === 0 || (m100 >= 1 && m100 <= 19) ? "few" : "other";
}, ["one", "few", "other"]);
define(["ru", "uk"], slavicEast, ["one", "few", "many", "other"]);
define(["pl"], (n) => {
  if (n === 1) return "one";
  const m10 = n % 10, m100 = n % 100;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return "few";
  return "many";
}, ["one", "few", "many", "other"]);
define(["cs", "sk"], czsk, ["one", "few", "many", "other"]);
define(["hr", "sr", "bs"], bcs, ["one", "few", "other"]);
define(["sl"], (n) => {
  const m100 = n % 100;
  return m100 === 1 ? "one" : m100 === 2 ? "two" : m100 === 3 || m100 === 4 ? "few" : "other";
}, ["one", "two", "few", "other"]);
define(["lt"], (n) => {
  const m10 = n % 10, m100 = n % 100;
  if (m100 >= 11 && m100 <= 19) return "other";
  return m10 === 1 ? "one" : m10 >= 2 ? "few" : "other";
}, ["one", "few", "many", "other"]);
define(["lv"], (n) => {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 0 || (m100 >= 11 && m100 <= 19)) return "zero";
  return m10 === 1 && m100 !== 11 ? "one" : "other";
}, ["zero", "one", "other"]);

function baseLanguage(locale: string | undefined): string {
  return (locale ?? "en").toLowerCase().split(/[-_]/)[0];
}

/** The rule for a full locale ("pt-PT") if one exists, else for its language ("pt"). */
function ruleFor(locale: string | undefined) {
  const full = (locale ?? "en").toLowerCase().replace(/_/g, "-");
  return RULES[full] ?? RULES[baseLanguage(locale)];
}

/** Plural category for a whole-number count. */
export function selectPlural(locale: string, count: number): PluralCategory {
  const rule = ruleFor(locale) ?? RULES.en;
  const n = Math.abs(Math.trunc(Number(count)));
  if (!Number.isFinite(n)) return "other";
  return rule.select(n);
}

export function pluralCategories(locale: string): PluralCategory[] {
  return [...(ruleFor(locale) ?? RULES.en).categories];
}

export const SUPPORTED_PLURAL_LANGUAGES = Object.keys(RULES);

/** Minimal Intl.PluralRules (cardinal, whole numbers) for engines without one. */
export class WohnlyPluralRules {
  private readonly locale: string;
  constructor(locales?: string | string[]) {
    this.locale = (Array.isArray(locales) ? locales[0] : locales) ?? "en";
    if (!ruleFor(this.locale)) throw new RangeError(`Unsupported locale: ${this.locale}`);
  }
  select(count: number): PluralCategory {
    return selectPlural(this.locale, count);
  }
  resolvedOptions() {
    return { locale: this.locale, type: "cardinal", pluralCategories: pluralCategories(this.locale) };
  }
  static supportedLocalesOf(locales: string | string[]): string[] {
    return (Array.isArray(locales) ? locales : [locales]).filter((l) => ruleFor(l));
  }
}

/** Installs WohnlyPluralRules when the JS engine has no Intl.PluralRules (Hermes). */
export function installPluralRulesIfMissing(): boolean {
  const g = globalThis as { Intl?: Record<string, unknown> };
  if (!g.Intl) g.Intl = {};
  if (typeof g.Intl.PluralRules === "function") return false;
  g.Intl.PluralRules = WohnlyPluralRules;
  return true;
}

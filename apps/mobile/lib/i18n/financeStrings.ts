import en from "../../i18n/finance/en.json";
import de from "../../i18n/finance/de.json";
import fr from "../../i18n/finance/fr.json";
import es from "../../i18n/finance/es.json";
import pt from "../../i18n/finance/pt.json";
import it from "../../i18n/finance/it.json";
import nl from "../../i18n/finance/nl.json";
import pl from "../../i18n/finance/pl.json";
import ro from "../../i18n/finance/ro.json";
import hu from "../../i18n/finance/hu.json";
import bg from "../../i18n/finance/bg.json";
import uk from "../../i18n/finance/uk.json";
import ru from "../../i18n/finance/ru.json";
import nb from "../../i18n/finance/nb.json";
import sv from "../../i18n/finance/sv.json";
import fi from "../../i18n/finance/fi.json";
import da from "../../i18n/finance/da.json";
import is from "../../i18n/finance/is.json";
import lt from "../../i18n/finance/lt.json";
import lv from "../../i18n/finance/lv.json";
import et from "../../i18n/finance/et.json";
import hr from "../../i18n/finance/hr.json";
import sr from "../../i18n/finance/sr.json";
import sl from "../../i18n/finance/sl.json";
import cs from "../../i18n/finance/cs.json";
import sk from "../../i18n/finance/sk.json";
import el from "../../i18n/finance/el.json";
import tr from "../../i18n/finance/tr.json";
import zh from "../../i18n/finance/zh.json";
import ja from "../../i18n/finance/ja.json";
import ko from "../../i18n/finance/ko.json";
import hi from "../../i18n/finance/hi.json";
import th from "../../i18n/finance/th.json";
import vi from "../../i18n/finance/vi.json";
import id from "../../i18n/finance/id.json";
import bn from "../../i18n/finance/bn.json";
import ms from "../../i18n/finance/ms.json";
import tl from "../../i18n/finance/tl.json";
import sw from "../../i18n/finance/sw.json";
import ta from "../../i18n/finance/ta.json";
import te from "../../i18n/finance/te.json";
import mr from "../../i18n/finance/mr.json";

/**
 * Strings for recurring-bill splits, the default split, refunds and bottle
 * deposits, one file per language in i18n/finance. `withFinanceStrings` adds
 * them under their own top-level keys; keys a language file already has win.
 */
export const FINANCE_STRINGS: Record<string, typeof en> = {
  en,
  de,
  fr,
  es,
  pt,
  it,
  nl,
  pl,
  ro,
  hu,
  bg,
  uk,
  ru,
  nb,
  sv,
  fi,
  da,
  is,
  lt,
  lv,
  et,
  hr,
  sr,
  sl,
  cs,
  sk,
  el,
  tr,
  zh,
  ja,
  ko,
  hi,
  th,
  vi,
  id,
  bn,
  ms,
  tl,
  sw,
  ta,
  te,
  mr,
};

type Tree = { [key: string]: string | Tree };

function mergeKeepExisting(base: Tree, extra: Tree): Tree {
  const out: Tree = { ...base };
  for (const [key, value] of Object.entries(extra)) {
    const current = out[key];
    if (current === undefined) out[key] = value;
    else if (typeof current === "object" && typeof value === "object") out[key] = mergeKeepExisting(current, value);
  }
  return out;
}

/**
 * Return i18next resources with the finance strings added before init, so the
 * first render already has them. Keys a language file already has win.
 */
export function withFinanceStrings<R extends Record<string, { translation: object }>>(resources: R): R {
  const out: Record<string, { translation: object }> = { ...resources };
  for (const [language, strings] of Object.entries(FINANCE_STRINGS)) {
    const translation = (out[language]?.translation ?? {}) as Tree;
    out[language] = { ...out[language], translation: mergeKeepExisting(translation, strings as unknown as Tree) };
  }
  return out as R;
}

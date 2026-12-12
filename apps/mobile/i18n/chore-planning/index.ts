/**
 * Strings for chore workload, one-time swaps and the last-spare restock
 * prompt. They live in their own folder so this work doesn't edit the 42
 * shared language files. `withChorePlanning` adds them under the
 * `chorePlanning` key; keys a language file already has win.
 */
import en from "./en.json";
import de from "./de.json";
import fr from "./fr.json";
import es from "./es.json";
import pt from "./pt.json";
import it from "./it.json";
import nl from "./nl.json";
import pl from "./pl.json";
import ro from "./ro.json";
import hu from "./hu.json";
import bg from "./bg.json";
import uk from "./uk.json";
import ru from "./ru.json";
import nb from "./nb.json";
import sv from "./sv.json";
import fi from "./fi.json";
import da from "./da.json";
import is from "./is.json";
import lt from "./lt.json";
import lv from "./lv.json";
import et from "./et.json";
import hr from "./hr.json";
import sr from "./sr.json";
import sl from "./sl.json";
import cs from "./cs.json";
import sk from "./sk.json";
import el from "./el.json";
import tr from "./tr.json";
import zh from "./zh.json";
import ja from "./ja.json";
import ko from "./ko.json";
import hi from "./hi.json";
import th from "./th.json";
import vi from "./vi.json";
import id from "./id.json";
import bn from "./bn.json";
import ms from "./ms.json";
import tl from "./tl.json";
import sw from "./sw.json";
import ta from "./ta.json";
import te from "./te.json";
import mr from "./mr.json";

export const CHORE_PLANNING_STRINGS = {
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
} as const;

type Tree = Record<string, unknown>;

export function withChorePlanning<R extends Record<string, { translation: object }>>(resources: R): R {
  const out: Record<string, { translation: object }> = { ...resources };
  for (const [language, strings] of Object.entries(CHORE_PLANNING_STRINGS)) {
    const translation = (out[language]?.translation ?? {}) as Tree;
    const existing = (translation.chorePlanning ?? {}) as Tree;
    out[language] = {
      ...out[language],
      translation: { ...translation, chorePlanning: { ...strings, ...existing } },
    };
  }
  return out as R;
}

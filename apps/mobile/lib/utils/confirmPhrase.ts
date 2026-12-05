/**
 * The delete-account screen asks people to type a phrase. It accepts the
 * phrase in their language and the English one, so nobody gets stuck if the
 * keyboard or translation makes the local phrase hard to type.
 */
export const ENGLISH_DELETE_PHRASE = "delete my account";

// Zero-width characters some keyboards insert in Indic scripts, plus BOM.
const INVISIBLE = /[​-‍⁠﻿]/g;

// Turkish and Azerbaijani have dotted and dotless i (İ/i and I/ı). Plain
// toLowerCase turns "İ" into "i" plus a combining dot and "I" into "i", so an
// all-caps Turkish phrase would never match. Fold all four to "i" first, which
// works whatever the device language is.
const TURKIC_I = /[İIı]/g;

// Romanian keyboards differ: some type the cedilla letters (ş, ţ) instead of
// the comma-below ones (ș, ț). Treat them as the same letter.
const RO_CEDILLA: Record<string, string> = { "ş": "ș", "Ş": "ș", "ţ": "ț", "Ţ": "ț" };
const RO_CEDILLA_RE = /[şŞţŢ]/g;

// Combining accents on Latin letters (U+0300 to U+036F). Used only for a second,
// looser comparison so someone without the accented keys ("sterge contul meu")
// can still confirm. Other scripts' marks are left alone.
const LATIN_MARKS = /[\u0300-\u036f]/g;

/** Comparable form: NFC, no invisible characters, single spaces, lowercase, no trailing full stop. */
export function normalizeConfirmPhrase(text: string): string {
  return text
    .normalize("NFC")
    .replace(TURKIC_I, "i")
    .replace(RO_CEDILLA_RE, (c) => RO_CEDILLA[c])
    .replace(INVISIBLE, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.!。।]+$/u, "")
    .trim()
    .toLowerCase();
}

export function matchesConfirmPhrase(typed: string, localizedPhrase: string): boolean {
  const input = normalizeConfirmPhrase(typed);
  if (!input) return false;
  const accepted = [localizedPhrase, ENGLISH_DELETE_PHRASE].map(normalizeConfirmPhrase).filter(Boolean);
  if (accepted.includes(input)) return true;
  const bare = withoutLatinMarks(input);
  return accepted.some((phrase) => withoutLatinMarks(phrase) === bare);
}

function withoutLatinMarks(text: string): string {
  return text.normalize("NFD").replace(LATIN_MARKS, "").normalize("NFC");
}

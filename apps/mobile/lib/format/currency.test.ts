import { test } from "node:test";
import assert from "node:assert/strict";
import { formatCurrency, numberLocale } from "./currency";

// Intl output uses non-breaking spaces; compare with plain spaces.
const plain = (s: string) => s.replace(/[  ]/g, " ");

test("amounts follow the app language instead of always German", () => {
  assert.equal(plain(formatCurrency(1234.5, "EUR", "en")), "€1,234.50");
  assert.equal(plain(formatCurrency(1234.5, "EUR", "de")), "1.234,50 €");
  assert.equal(plain(formatCurrency(1234.5, "EUR", "fr")), "1 234,50 €");
  assert.equal(plain(formatCurrency(1234.5, "USD", "en")), "$1,234.50");
});

test("Portuguese and Serbian use the variants the translations are written in", () => {
  assert.equal(numberLocale("pt"), "pt-PT");
  assert.equal(numberLocale("sr"), "sr-Latn");
  assert.equal(numberLocale("de"), "de");
});

test("an unknown locale still returns a formatted amount", () => {
  assert.match(plain(formatCurrency(5, "EUR", "xx-invalid-locale-tag-!!")), /5[.,]00/);
});

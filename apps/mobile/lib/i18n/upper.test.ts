import { test } from "node:test";
import assert from "node:assert/strict";
import { upperForLocale } from "./upper";

test("Turkish keeps the dotted capital İ and maps ı to I", () => {
  assert.equal(upperForLocale("Tüm ev işleri", "tr"), "TÜM EV İŞLERİ");
  assert.equal(upperForLocale("ılık", "tr"), "ILIK");
});

test("Greek capitals drop the tonos but keep the dialytika", () => {
  assert.equal(upperForLocale("Συνολικές δαπάνες", "el"), "ΣΥΝΟΛΙΚΕΣ ΔΑΠΑΝΕΣ");
  assert.equal(upperForLocale("Ανά κατηγορία", "el"), "ΑΝΑ ΚΑΤΗΓΟΡΙΑ");
  assert.equal(upperForLocale("προϋπολογισμός", "el"), "ΠΡΟΫΠΟΛΟΓΙΣΜΟΣ");
});

test("other languages use the normal uppercase", () => {
  assert.equal(upperForLocale("Einstellungen", "de"), "EINSTELLUNGEN");
  assert.equal(upperForLocale("Paramètres", "fr-FR"), "PARAMÈTRES");
  assert.equal(upperForLocale("information", "en"), "INFORMATION");
});

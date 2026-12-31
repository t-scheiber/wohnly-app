import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ENGLISH_DELETE_PHRASE, matchesConfirmPhrase } from "./confirmPhrase";

test("accepts the localized phrase and the English one", () => {
  assert.equal(matchesConfirmPhrase("mein konto löschen", "mein konto löschen"), true);
  assert.equal(matchesConfirmPhrase("delete my account", "mein konto löschen"), true);
  assert.equal(matchesConfirmPhrase("मेरा अकाउंट हटाओ", "मेरा अकाउंट हटाओ"), true);
});

test("ignores case, extra spaces, a trailing full stop and zero-width joiners", () => {
  assert.equal(matchesConfirmPhrase("  Mein  Konto Löschen. ", "mein konto löschen"), true);
  assert.equal(matchesConfirmPhrase("Delete my account", "futa akaunti yangu"), true);
  assert.equal(matchesConfirmPhrase("నా అకౌంట్‌ తొలగించు", "నా అకౌంట్ తొలగించు"), true);
  assert.equal(matchesConfirmPhrase("मेरा अकाउंट हटाओ।", "मेरा अकाउंट हटाओ"), true);
});

test("matches a Turkish phrase typed in capitals or without Turkish letters", () => {
  assert.equal(matchesConfirmPhrase("HESABIMI SİL", "hesabımı sil"), true);
  assert.equal(matchesConfirmPhrase("Hesabımı Sil", "hesabımı sil"), true);
  assert.equal(matchesConfirmPhrase("hesabimi sil", "hesabımı sil"), true);
  assert.equal(matchesConfirmPhrase("DELETE MY ACCOUNT", "hesabımı sil"), true);
  assert.equal(matchesConfirmPhrase("HESABIMI", "hesabımı sil"), false);
});

test("matches a Romanian phrase typed with cedilla letters or without accents", () => {
  assert.equal(matchesConfirmPhrase("șterge contul meu", "șterge contul meu"), true);
  assert.equal(matchesConfirmPhrase("\u015fterge contul meu", "\u0219terge contul meu"), true);
  assert.equal(matchesConfirmPhrase("ŞTERGE CONTUL MEU", "șterge contul meu"), true);
  assert.equal(matchesConfirmPhrase("sterge contul meu", "șterge contul meu"), true);
  assert.equal(matchesConfirmPhrase("mein konto loschen", "mein konto löschen"), true);
  assert.equal(matchesConfirmPhrase("sterge contul", "șterge contul meu"), false);
});

test("rejects anything else", () => {
  assert.equal(matchesConfirmPhrase("", "mein konto löschen"), false);
  assert.equal(matchesConfirmPhrase("   ", ""), false);
  assert.equal(matchesConfirmPhrase("mein konto", "mein konto löschen"), false);
  assert.equal(matchesConfirmPhrase("delete account", "mein konto löschen"), false);
});

test("every locale has its own phrase, typeable and different from English", () => {
  const dir = join(__dirname, "..", "..", "i18n");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    const phrase: string | undefined = JSON.parse(readFileSync(join(dir, file), "utf8")).deleteAccount?.confirmPhrase;
    assert.ok(phrase && phrase.trim(), `${file} has no deleteAccount.confirmPhrase`);
    if (file === "en.json") assert.equal(phrase, ENGLISH_DELETE_PHRASE);
    else assert.notEqual(phrase.trim().toLowerCase(), ENGLISH_DELETE_PHRASE, `${file} still uses the English phrase`);
    assert.equal(matchesConfirmPhrase(phrase, phrase), true, `${file} phrase doesn't match itself`);
  }
});

test("each locale explains retention separately from the items deleted", () => {
  const dir = join(__dirname, "..", "..", "i18n");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    const { deleteAccount, support } = JSON.parse(readFileSync(join(dir, file), "utf8"));
    assert.match(deleteAccount.retainedData, /Stripe/, file);
    assert.ok(deleteAccount.itemMembershipsAndKeys?.trim(), file);
    assert.ok(deleteAccount.confirmMessage?.trim() && support.faqDeleteA?.trim(), file);
    assert.doesNotMatch(
      [deleteAccount.confirmMessage, support.faqDeleteA].join(" "),
      /all (your|personal|associated) data/i,
      file,
    );
  }
});

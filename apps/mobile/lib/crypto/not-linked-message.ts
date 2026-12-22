import i18n from "@/i18n";

/** Checked by name, so lists and error handlers don't load the encryption code. */
export function isKeyMissing(error: unknown): error is Error {
  return error instanceof Error && error.name.endsWith("EncryptionKeyMissingError");
}

/** What to do when this device doesn't hold the key needed to save something. */
export function deviceNotLinkedMessage(): string {
  return i18n.t("access.errors.notLinked", {
    tab: i18n.t("tabs.home"),
    button: i18n.t("household.linkDevice"),
  });
}

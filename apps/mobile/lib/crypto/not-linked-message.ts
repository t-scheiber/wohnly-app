import i18n from "@/i18n";

/** What to do when this device doesn't hold the key needed to save something. */
export function deviceNotLinkedMessage(): string {
  return i18n.t("access.errors.notLinked", {
    tab: i18n.t("tabs.home"),
    button: i18n.t("household.linkDevice"),
  });
}

/**
 * Strings for recurring-bill splits, the default split, refunds and bottle
 * deposits. They live here instead of the 42 language files so the finance
 * work can ship without touching those files. `withFinanceStrings` adds
 * them under their own top-level keys; keys already present in a language
 * file win. Languages without an entry here fall back to English.
 */
const en = {
  financeSplit: {
    whoPays: "Who pays",
    fixed: "Fixed",
    errorNobody: "Choose at least one person.",
    errorInvalid: "Check the numbers. Use at most two decimals.",
    errorFixedLeft: "{{amount}} still needs a person.",
    errorFixedOver: "The amounts are {{amount}} more than the total.",
    includeNewMembers: "Add people who move in later",
    includeNewMembersHint: "They join this bill and everyone's part is recalculated.",
    pastUnchanged: "Changes apply from now on. Expenses you already recorded stay as they are.",
  },
  splitDefault: {
    using: "Starting with your household's default split. Changes here apply to this expense only.",
    save: "Save as default split",
    saveHint: "New expenses will start with this split",
    clear: "Remove default",
    savedTitle: "Default saved",
    savedMessage: "New expenses start with this split. You can still change it for any single expense.",
    saveFailed: "Couldn't save the default split.",
  },
  refunds: {
    sectionTitle: "Refunds",
    addTitle: "Record a refund",
    editTitle: "Edit refund",
    defaultTitle: "Refund: {{title}}",
    forPurchase: "For {{title}}, {{amount}}. The purchase itself stays as it is.",
    amountLabel: "Amount refunded",
    leftToRefund: "{{amount}} left to refund. Use all of it",
    receivedBy: "Who got the money back?",
    whoseShare: "Whose share goes down?",
    modeEveryone: "Everyone's share",
    modeOne: "One person's item",
    whoseItem: "Whose item was it?",
    shareGoesDown: "Share goes down by",
    ofShare: "of {{amount}}",
    save: "Save refund",
    saveFailed: "Couldn't save the refund.",
    tooMuch: "Only {{amount}} of this purchase is left to refund.",
    pickPerson: "Choose whose item was returned.",
    personTooMuch: "{{name}} has only {{amount}} of this purchase left.",
    customMismatch: "The parts add up to {{parts}}, not {{total}}.",
    deleteTitle: "Delete refund",
    deleteMessage: "Balances go back to how they were before this refund.",
    deleteExpenseWithRefunds: "Its refunds are deleted too, and balances change back.",
    editHint: "This purchase has refunds, so its currency stays fixed and its total can't go below what was refunded.",
    badge: "Refund",
    receivedByName: "{{name}} has it",
    refundedAmount: "{{amount}} refunded",
    moneyBackAmount: "{{amount}} back",
    analyticsNet: "After {{amount}} in refunds and deposits",
  },
  deposits: {
    addTitle: "Bottle deposit",
    editTitle: "Edit deposit",
    defaultTitle: "Bottle deposit",
    intro: "Returned bottles or crates? Record the money here. No receipt needed.",
    amountLabel: "Amount ({{currency}})",
    receivedBy: "Who has the money?",
    sharedBy: "Whose money is it?",
    save: "Save deposit",
    saveFailed: "Couldn't save the deposit.",
    deleteTitle: "Delete deposit",
    deleteMessage: "Balances go back to how they were before this deposit.",
    badge: "Deposit",
  },
};

type Strings = typeof en;

const de: Strings = {
  financeSplit: {
    whoPays: "Wer zahlt",
    fixed: "Fester Betrag",
    errorNobody: "Wähle mindestens eine Person.",
    errorInvalid: "Prüfe die Zahlen. Höchstens zwei Nachkommastellen.",
    errorFixedLeft: "{{amount}} ist noch niemandem zugeteilt.",
    errorFixedOver: "Die Beträge sind {{amount}} höher als die Summe.",
    includeNewMembers: "Später Einziehende hinzufügen",
    includeNewMembersHint: "Sie kommen zu dieser Rechnung dazu und alle Anteile werden neu berechnet.",
    pastUnchanged: "Änderungen gelten ab jetzt. Bereits erfasste Ausgaben bleiben, wie sie sind.",
  },
  splitDefault: {
    using: "Startet mit der Standard-Aufteilung eures Haushalts. Änderungen hier gelten nur für diese Ausgabe.",
    save: "Als Standard-Aufteilung speichern",
    saveHint: "Neue Ausgaben starten mit dieser Aufteilung",
    clear: "Standard entfernen",
    savedTitle: "Standard gespeichert",
    savedMessage: "Neue Ausgaben starten mit dieser Aufteilung. Du kannst sie für jede einzelne Ausgabe ändern.",
    saveFailed: "Die Standard-Aufteilung konnte nicht gespeichert werden.",
  },
  refunds: {
    sectionTitle: "Rückerstattungen",
    addTitle: "Rückerstattung erfassen",
    editTitle: "Rückerstattung bearbeiten",
    defaultTitle: "Rückerstattung: {{title}}",
    forPurchase: "Für {{title}}, {{amount}}. Der Einkauf selbst bleibt unverändert.",
    amountLabel: "Erstatteter Betrag",
    leftToRefund: "Noch {{amount}} erstattbar. Alles übernehmen",
    receivedBy: "Wer hat das Geld zurückbekommen?",
    whoseShare: "Wessen Anteil sinkt?",
    modeEveryone: "Anteile aller",
    modeOne: "Artikel einer Person",
    whoseItem: "Wem gehörte der Artikel?",
    shareGoesDown: "Anteil sinkt um",
    ofShare: "von {{amount}}",
    save: "Rückerstattung speichern",
    saveFailed: "Die Rückerstattung konnte nicht gespeichert werden.",
    tooMuch: "Von diesem Einkauf sind nur noch {{amount}} erstattbar.",
    pickPerson: "Wähle, wessen Artikel zurückgegeben wurde.",
    personTooMuch: "{{name}} hat von diesem Einkauf nur noch {{amount}} offen.",
    customMismatch: "Die Teile ergeben {{parts}}, nicht {{total}}.",
    deleteTitle: "Rückerstattung löschen",
    deleteMessage: "Die Salden sind danach wieder wie vor dieser Rückerstattung.",
    deleteExpenseWithRefunds: "Ihre Rückerstattungen werden mitgelöscht und die Salden ändern sich zurück.",
    editHint: "Dieser Einkauf hat Rückerstattungen. Die Währung bleibt daher fest und die Summe kann nicht unter den erstatteten Betrag fallen.",
    badge: "Rückerstattung",
    receivedByName: "bei {{name}}",
    refundedAmount: "{{amount}} erstattet",
    moneyBackAmount: "{{amount}} zurück",
    analyticsNet: "Nach {{amount}} aus Rückerstattungen und Pfand",
  },
  deposits: {
    addTitle: "Pfand",
    editTitle: "Pfand bearbeiten",
    defaultTitle: "Flaschenpfand",
    intro: "Flaschen oder Kisten zurückgebracht? Erfasse das Geld hier. Ein Beleg ist nicht nötig.",
    amountLabel: "Betrag ({{currency}})",
    receivedBy: "Wer hat das Geld?",
    sharedBy: "Wem gehört das Geld?",
    save: "Pfand speichern",
    saveFailed: "Das Pfand konnte nicht gespeichert werden.",
    deleteTitle: "Pfand löschen",
    deleteMessage: "Die Salden sind danach wieder wie vor diesem Pfand.",
    badge: "Pfand",
  },
};

export const FINANCE_STRINGS: Record<string, Strings> = { en, de };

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

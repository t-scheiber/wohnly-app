/**
 * Names for the settle-up card. The members list (GET /api/members) already
 * resolves nicknames and account names on every deployed API version, so the
 * card prefers it. The settle-up endpoint's own name is the fallback: older
 * APIs send "Member" or an email there, newer ones the same name as the list.
 *
 * Names are always real names, never a "You" label. "Mark as paid" saves the
 * settlement as an expense the whole household sees, so a stored "You" would
 * read as the wrong person for everyone else. When the current user pays or
 * gets paid, the card picks a dedicated "You pay ..." / "... pays you" string
 * instead, which also avoids putting a fixed-case "you" into a sentence slot.
 */
export type SettleUpMember = {
  id: string;
  isCurrentUser?: boolean;
  nickname?: string | null;
  displayName?: string | null;
  email?: string | null;
};

export type SettlementInput = {
  from: string;
  to: string;
  fromName?: string | null;
  toName?: string | null;
};

export type NamedSettlement<T extends SettlementInput> = T & {
  fromName: string;
  toName: string;
  fromIsYou: boolean;
  toIsYou: boolean;
};

export function memberNameMap(members: readonly SettleUpMember[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const m of members) {
    const name = m.nickname || m.displayName || m.email || "";
    if (name) map.set(m.id, name);
  }
  return map;
}

export function currentMemberId(members: readonly SettleUpMember[]): string | undefined {
  return members.find((m) => m.isCurrentUser)?.id;
}

export function withSettlementNames<T extends SettlementInput>(
  settlements: readonly T[],
  names: ReadonlyMap<string, string>,
  fallback: string,
  youId?: string,
): NamedSettlement<T>[] {
  return settlements.map((s) => ({
    ...s,
    fromName: names.get(s.from) || s.fromName || fallback,
    toName: names.get(s.to) || s.toName || fallback,
    fromIsYou: youId !== undefined && s.from === youId,
    toIsYou: youId !== undefined && s.to === youId,
  }));
}

type Translate = (key: string, options: Record<string, unknown>) => string;

/** Title of the expense that "Mark as paid" saves. Real names only. */
export function settlementTitle(s: NamedSettlement<SettlementInput>, t: Translate): string {
  return t("expenses.settlementTitle", {
    defaultValue: "Settlement from {{from}} to {{to}}",
    from: s.fromName,
    to: s.toName,
  });
}

const TEXTS = {
  line: {
    other: ["expenses.settlementPays", "{{from}} pays {{to}}"],
    youPay: ["expenses.settlementYouPay", "You pay {{to}}"],
    paysYou: ["expenses.settlementPaysYou", "{{from}} pays you"],
  },
  a11y: {
    other: ["expenses.settlementPaysA11y", "{{from}} pays {{amount}} to {{to}}"],
    youPay: ["expenses.settlementYouPayA11y", "You pay {{amount}} to {{to}}"],
    paysYou: ["expenses.settlementPaysYouA11y", "{{from}} pays you {{amount}}"],
  },
  markPaid: {
    other: ["expenses.markAsPaidA11y", "Mark payment of {{amount}} from {{from}} to {{to}} as paid"],
    youPay: ["expenses.markAsPaidYouPayA11y", "Mark your payment of {{amount}} to {{to}} as paid"],
    paysYou: ["expenses.markAsPaidPaysYouA11y", "Mark the payment of {{amount}} from {{from}} to you as paid"],
  },
} as const;

/** Row text, row screen-reader label or "mark as paid" label for one settlement. */
export function settlementText(
  kind: keyof typeof TEXTS,
  s: NamedSettlement<SettlementInput>,
  amount: string,
  t: Translate,
): string {
  const variant = s.fromIsYou ? "youPay" : s.toIsYou ? "paysYou" : "other";
  const [key, defaultValue] = TEXTS[kind][variant];
  return t(key, { defaultValue, from: s.fromName, to: s.toName, amount });
}

import { Decimal } from "@prisma/client-runtime-utils";
import type { Prisma } from "@prisma/client";
import { allocateMoney } from "./money-splits.js";
import { badRequest } from "./request-validation.js";

/**
 * Refunds and bottle deposits ("credits").
 *
 * A credit is money that came back to the household. The member who received
 * it (`receivedById`) now holds money that belongs to the people in its
 * splits. In balance terms a credit works like an expense in reverse: the
 * receiver's "paid" goes down by the amount and each split member's "owed"
 * goes down by their part. Expense rows are never changed or made negative.
 */

const ZERO = new Decimal(0);
const cents = (v: Decimal) => v.toDecimalPlaces(2);

export type CreditSplit = { memberId: string; amount: Decimal };
export type RefundMode = "proportional" | "member" | "custom";

export type RefundPlanInput = {
  expense: { amount: Decimal | string | number; splits: { memberId: string; amount: Decimal | string | number }[] };
  /** Credits already linked to this purchase, without the one being edited. */
  otherCredits: { amount: Decimal | string | number; splits: { memberId: string; amount: Decimal | string | number }[] }[];
  amount: Decimal;
  mode: RefundMode;
  memberId?: string;
  splits?: { memberId: string; amount: number }[];
};

/**
 * What is left to refund: the purchase total minus earlier refunds, and for
 * each person their share minus what earlier refunds already gave back.
 */
export function refundableShares(input: Pick<RefundPlanInput, "expense" | "otherCredits">) {
  const remaining = new Map<string, Decimal>();
  for (const s of input.expense.splits) remaining.set(s.memberId, (remaining.get(s.memberId) ?? ZERO).add(new Decimal(s.amount)));
  let refunded = ZERO;
  for (const credit of input.otherCredits) {
    refunded = refunded.add(new Decimal(credit.amount));
    for (const s of credit.splits) remaining.set(s.memberId, (remaining.get(s.memberId) ?? ZERO).minus(new Decimal(s.amount)));
  }
  const perMember = [...remaining].map(([memberId, amount]) => ({ memberId, amount: amount.isNegative() ? ZERO : amount }));
  const shareTotal = perMember.reduce((v, s) => v.add(s.amount), ZERO);
  const totalLeft = new Decimal(input.expense.amount).minus(refunded);
  // A member who left the household takes their split row with them, so the
  // shares can add up to less than the purchase. Never credit more than either.
  const refundable = Decimal.max(ZERO, Decimal.min(totalLeft, shareTotal));
  return { perMember, refundable };
}

/**
 * Work out whose share a refund lowers. Throws a 400 with a readable message
 * when the refund is larger than what's left, or a person would get back more
 * than their share.
 */
export function planRefund(input: RefundPlanInput): CreditSplit[] {
  const amount = cents(input.amount);
  if (amount.lte(0)) badRequest("A refund must be more than zero");
  const { perMember, refundable } = refundableShares(input);
  if (amount.gt(refundable)) badRequest(`This refund is more than what's left of the purchase (${refundable.toFixed(2)})`);
  const left = new Map(perMember.map((s) => [s.memberId, s.amount]));

  if (input.mode === "member") {
    if (!input.memberId || !left.has(input.memberId)) badRequest("Choose someone who had a share of this purchase");
    const share = left.get(input.memberId!)!;
    if (amount.gt(share)) badRequest(`That person has only ${share.toFixed(2)} of this purchase left to refund`);
    return [{ memberId: input.memberId!, amount }];
  }
  if (input.mode === "custom") {
    const rows = (input.splits ?? []).filter((s) => s.amount > 0);
    if (!rows.length) badRequest("Enter how much of the refund goes to each person");
    if (new Set(rows.map((r) => r.memberId)).size !== rows.length) badRequest("Each person can appear only once in a refund");
    let sum = ZERO;
    const out: CreditSplit[] = [];
    for (const row of rows) {
      const value = new Decimal(row.amount);
      if (!value.mul(100).isInteger()) badRequest("Refund amounts can have at most two decimals");
      const share = left.get(row.memberId);
      if (share === undefined) badRequest("Only people who had a share of this purchase can get part of the refund");
      if (value.gt(share!)) badRequest(`Someone would get back more than their share (${share!.toFixed(2)})`);
      sum = sum.add(value);
      out.push({ memberId: row.memberId, amount: value });
    }
    if (!sum.eq(amount)) badRequest("The refund amounts must add up to the refund total");
    return out;
  }
  // Proportional: lower everyone's share by the same fraction. Each person's
  // part is at most their remaining share because the refund is at most the
  // sum of those shares.
  const weights = perMember.filter((s) => s.amount.gt(0));
  if (!weights.length) badRequest("Nothing is left to refund on this purchase");
  return allocateMoney(amount, weights.map((s) => ({ memberId: s.memberId, weight: s.amount })))
    .filter((s) => s.amount.gt(0));
}

/** Split a bottle deposit or other credit between household members. */
export function planDeposit(
  amount: Decimal,
  householdMemberIds: string[],
  participantIds: string[] | undefined,
  splits: { memberId: string; amount: number }[] | undefined,
): { splitType: "equal" | "custom"; splits: CreditSplit[] } {
  const total = cents(amount);
  if (total.lte(0)) badRequest("A deposit must be more than zero");
  const allowed = new Set(householdMemberIds);
  if (splits?.length) {
    const rows = splits.filter((s) => s.amount > 0);
    if (new Set(rows.map((r) => r.memberId)).size !== rows.length) badRequest("Each person can appear only once");
    if (rows.some((r) => !allowed.has(r.memberId))) badRequest("Every person must belong to this household");
    if (rows.some((r) => !new Decimal(r.amount).mul(100).isInteger())) badRequest("Amounts can have at most two decimals");
    const sum = rows.reduce((v, r) => v.add(new Decimal(r.amount)), ZERO);
    if (!sum.eq(total)) badRequest("The amounts must add up to the deposit total");
    return { splitType: "custom", splits: rows.map((r) => ({ memberId: r.memberId, amount: new Decimal(r.amount) })) };
  }
  const ids = participantIds?.length ? participantIds : householdMemberIds;
  if (new Set(ids).size !== ids.length) badRequest("Each person can appear only once");
  if (ids.some((id) => !allowed.has(id))) badRequest("Every person must belong to this household");
  return { splitType: "equal", splits: allocateMoney(total, ids.map((memberId) => ({ memberId, weight: new Decimal(1) }))) };
}

/**
 * Before a purchase is edited, make sure its refunds still fit: the new total
 * and each person's new share must cover what was already refunded, and the
 * currency must stay the same.
 */
export async function assertRefundsStillFit(
  tx: Prisma.TransactionClient,
  expenseId: string,
  next: { amount?: Decimal; currency?: string; splits?: { memberId: string; amount: Decimal }[] | null },
  current: { currency: string },
) {
  // Same row lock as refund creation, so an edit and a new refund can't both pass.
  await tx.$queryRaw`SELECT id FROM "Expense" WHERE id = ${expenseId} FOR UPDATE`;
  const credits = await tx.expenseCredit.findMany({ where: { expenseId }, include: { splits: true } });
  if (!credits.length) return;
  if (next.currency !== undefined && next.currency !== current.currency) {
    badRequest("This purchase has refunds, so its currency can't change. Delete the refunds first");
  }
  const refunded = credits.reduce((v, c) => v.add(new Decimal(c.amount)), ZERO);
  if (next.amount !== undefined && next.amount.lt(refunded)) {
    badRequest(`This purchase has ${refunded.toFixed(2)} in refunds. The total can't go below that`);
  }
  if (next.splits) {
    const shares = new Map(next.splits.map((s) => [s.memberId, new Decimal(s.amount)]));
    const credited = new Map<string, Decimal>();
    for (const c of credits) for (const s of c.splits) credited.set(s.memberId, (credited.get(s.memberId) ?? ZERO).add(new Decimal(s.amount)));
    for (const [memberId, amount] of credited) {
      if ((shares.get(memberId) ?? ZERO).lt(amount)) {
        badRequest("Someone's new share would be smaller than what they already got back. Change or delete the refund first");
      }
    }
  }
}

type CreditForLedger = { amount: Decimal | string | number; currency: string; receivedById: string; splits: { memberId: string; amount: Decimal | string | number }[] };

/**
 * Apply credits to a running paid/owed tally keyed by member id. `userToMember`
 * maps the receiver's user id to their member row; a receiver who has left the
 * household is skipped, the same way a departed payer is.
 */
export function applyCreditsToTally(
  credits: CreditForLedger[],
  userToMember: Map<string, string>,
  convert: (amount: number, currency: string) => number,
  tally: Map<string, { paid: number; owed: number }>,
) {
  const entry = (id: string) => {
    let e = tally.get(id);
    if (!e) tally.set(id, (e = { paid: 0, owed: 0 }));
    return e;
  };
  for (const credit of credits) {
    const receiver = userToMember.get(credit.receivedById);
    if (receiver) entry(receiver).paid -= convert(Number(credit.amount), credit.currency);
    for (const s of credit.splits) entry(s.memberId).owed -= convert(Number(s.amount), credit.currency);
  }
}

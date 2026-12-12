import { Decimal } from "@prisma/client-runtime-utils";
import type { Prisma } from "@prisma/client";
import { allocateMoney } from "./money-splits.js";
import { badRequest } from "./request-validation.js";

/**
 * Saved splits for recurring bills and the household's default split.
 *
 * A saved split keeps the people on the bill and their weight (percentage,
 * shares or fixed amount). When the bill total changes, the amounts are
 * recalculated from those weights with the same whole-cent rule as one-off
 * expenses, so the shares always add up to the bill exactly.
 */

export type SavedSplitType = "equal" | "fixed" | "percentage" | "shares";
export type SavedSplitInput = { memberId: string; amount?: number; percentage?: number; shares?: number };
export type SavedSplitRow = { memberId: string; amount: Decimal; percentage: Decimal | null; shares: Decimal | null };

const ZERO = new Decimal(0);
const HUNDRED = new Decimal(100);

/**
 * Validate the people and weights for a recurring bill and work out each
 * person's amount. Every member id must belong to `householdMemberIds`.
 * Rows with a zero weight are dropped, so "0%" means "not on this bill".
 */
export function savedSplitRows(
  total: Decimal,
  type: SavedSplitType,
  householdMemberIds: string[],
  input: SavedSplitInput[] | undefined,
): SavedSplitRow[] {
  const allowed = new Set(householdMemberIds);
  const rows: SavedSplitInput[] = input ?? householdMemberIds.map((memberId) => ({ memberId }));
  const ids = rows.map((r) => r.memberId);
  if (new Set(ids).size !== ids.length) badRequest("Each person can appear only once in a split");
  if (ids.some((id) => !allowed.has(id))) badRequest("Every person in the split must belong to this household");

  if (type === "equal") {
    if (!rows.length) badRequest("Choose at least one person for this bill");
    return allocateMoney(total, rows.map((r) => ({ memberId: r.memberId, weight: new Decimal(1) }))).map((s) => ({
      memberId: s.memberId, amount: s.amount, percentage: null, shares: null,
    }));
  }
  if (type === "percentage") {
    const kept = rows.filter((r) => (r.percentage ?? 0) > 0);
    if (!kept.length) badRequest("Choose at least one person for this bill");
    const sum = kept.reduce((v, r) => v.add(new Decimal(r.percentage!)), ZERO);
    if (!sum.eq(HUNDRED)) badRequest("Percentages must add up to 100");
    const amounts = allocateMoney(total, kept.map((r) => ({ memberId: r.memberId, weight: new Decimal(r.percentage!) })));
    return amounts.map((s, i) => ({ memberId: s.memberId, amount: s.amount, percentage: new Decimal(kept[i].percentage!), shares: null }));
  }
  if (type === "shares") {
    const kept = rows.filter((r) => (r.shares ?? 0) > 0);
    if (!kept.length) badRequest("Choose at least one person for this bill");
    const amounts = allocateMoney(total, kept.map((r) => ({ memberId: r.memberId, weight: new Decimal(r.shares!) })));
    return amounts.map((s, i) => ({ memberId: s.memberId, amount: s.amount, percentage: null, shares: new Decimal(kept[i].shares!) }));
  }
  if (type === "fixed") {
    const kept = rows.filter((r) => (r.amount ?? 0) > 0);
    if (!kept.length) badRequest("Choose at least one person for this bill");
    if (kept.some((r) => !new Decimal(r.amount!).mul(100).isInteger())) badRequest("Amounts can have at most two decimals");
    const sum = kept.reduce((v, r) => v.add(new Decimal(r.amount!)), ZERO);
    if (!sum.eq(total)) badRequest("Fixed amounts must add up to the bill total");
    return kept.map((r) => ({ memberId: r.memberId, amount: new Decimal(r.amount!), percentage: null, shares: null }));
  }
  return badRequest("Invalid split type");
}

/**
 * Recalculate stored rows for a new total. Equal, percentage and shares keep
 * their weights. Fixed amounts can't stretch on their own, so a new total
 * needs new amounts from the person editing the bill. Old bills without saved
 * weights follow their old amounts (see weightSource).
 */
export function recalculatedRows(total: Decimal, type: string, rows: SavedSplitRow[]): SavedSplitRow[] {
  if (!rows.length) return [];
  if (type === "fixed") {
    const sum = rows.reduce((v, r) => v.add(r.amount), ZERO);
    if (!sum.eq(total)) badRequest("This bill uses fixed amounts. Enter each person's new amount so they add up to the new total");
    return rows;
  }
  const weights = savedWeights(type, rows);
  const amounts = allocateMoney(total, rows.map((r, i) => ({ memberId: r.memberId, weight: weights[i] })));
  return rows.map((r, i) => ({ ...r, amount: amounts[i].amount }));
}

/**
 * Bills saved before percentages and shares were stored have the type but no
 * weights, and some carry a type the bill editor never offered ("custom").
 * Before weights were stored, a new total was spread in proportion to the old
 * amounts. Those bills keep that rule, so they split the same way as before
 * and nothing is rewritten until someone edits the split itself.
 *
 * "mixed" means some people have a saved weight and some don't. No app ever
 * wrote that, so it isn't guessed at.
 */
function weightSource(type: string, rows: SavedSplitRow[]): "stored" | "legacy" | "mixed" {
  if (type === "equal" || type === "fixed") return "stored";
  if (type !== "percentage" && type !== "shares") return "legacy";
  const stored = rows.filter((r) => (type === "percentage" ? r.percentage : r.shares) !== null).length;
  return stored === rows.length ? "stored" : stored === 0 ? "legacy" : "mixed";
}

/** Old amounts as weights; if they are all zero, everyone on the bill counts the same. */
function legacyWeights(rows: SavedSplitRow[]): Decimal[] {
  const sum = rows.reduce((v, r) => v.add(r.amount), ZERO);
  return rows.map((r) => (sum.gt(0) ? r.amount : new Decimal(1)));
}

function savedWeights(type: string, rows: SavedSplitRow[]): Decimal[] {
  const source = weightSource(type, rows);
  if (source === "mixed") badRequest("Some people on this bill have no saved part. Enter each person's part again");
  if (source === "legacy") return legacyWeights(rows);
  if (type === "percentage") return rows.map((r) => r.percentage!);
  if (type === "shares") return rows.map((r) => r.shares!);
  return rows.map(() => new Decimal(1));
}

/**
 * Give out `values` (hundredths of a percent) again so they total exactly
 * 100%, keeping their proportions. Leftover hundredths go to the largest
 * remainders, ties to the earlier row.
 */
export function renormalizePercentages(values: Decimal[]): Decimal[] {
  const hundredths = values.map((v) => v.mul(100).toDecimalPlaces(0));
  const sum = hundredths.reduce((v, h) => v.add(h), ZERO);
  if (sum.lte(0)) {
    const base = Math.floor(10000 / values.length);
    const left = 10000 - base * values.length;
    return values.map((_, i) => new Decimal(base + (i < left ? 1 : 0)).div(100));
  }
  const rows = hundredths.map((h, index) => {
    const exact = h.mul(10000).div(sum);
    return { index, value: exact.floor(), remainder: exact.minus(exact.floor()) };
  });
  let left = 10000 - rows.reduce((v, r) => v.add(r.value), ZERO).toNumber();
  const order = [...rows].sort((a, b) => b.remainder.cmp(a.remainder) || a.index - b.index);
  for (let i = 0; left > 0; i = (i + 1) % order.length, left--) order[i].value = order[i].value.add(1);
  return rows.map((r) => r.value.div(100));
}

/** Replace a subscription's split rows inside a transaction. */
export async function writeSubscriptionSplits(tx: Prisma.TransactionClient, subscriptionId: string, rows: SavedSplitRow[]) {
  await tx.subscriptionSplit.deleteMany({ where: { subscriptionId } });
  if (rows.length) {
    await tx.subscriptionSplit.createMany({
      data: rows.map((r) => ({ subscriptionId, memberId: r.memberId, amount: r.amount, percentage: r.percentage, shares: r.shares })),
    });
  }
}

/**
 * Someone is leaving: take them off every recurring bill and the default
 * split, and spread their part over the people who stay. Call this before the
 * member row is deleted. Past expenses are not touched.
 *
 * - equal and shares bills keep everyone else's weight
 * - percentage bills scale the remaining percentages back up to 100%
 * - fixed bills spread the leaver's amount in proportion to the other amounts
 * - a bill with nobody left falls back to an equal split between everyone who stays
 * - an old bill without saved weights spreads the part in proportion to the other amounts
 */
export async function removeMemberFromFinanceSplits(tx: Prisma.TransactionClient, householdId: string, memberId: string) {
  const subscriptions = await tx.subscription.findMany({
    where: { householdId, splits: { some: { memberId } } },
    include: { splits: true },
  });
  const stayingIds = (await tx.householdMember.findMany({ where: { householdId, id: { not: memberId } }, select: { id: true } })).map((m) => m.id);

  for (const sub of subscriptions) {
    const remaining: SavedSplitRow[] = sub.splits
      .filter((s) => s.memberId !== memberId)
      .map((s) => ({ memberId: s.memberId, amount: new Decimal(s.amount), percentage: s.percentage ? new Decimal(s.percentage) : null, shares: s.shares ? new Decimal(s.shares) : null }));
    const total = new Decimal(sub.amount);
    let type = sub.splitType;
    let rows: SavedSplitRow[];
    if (!remaining.length) {
      type = "equal";
      rows = stayingIds.length ? savedSplitRows(total, "equal", stayingIds, undefined) : [];
    } else if (weightSource(type, remaining) !== "stored") {
      // Weights missing (old bill): spread the leaver's part over the old
      // amounts. Leaving must never fail on a bill's old data.
      const amounts = allocateMoney(total, legacyWeights(remaining).map((weight, i) => ({ memberId: remaining[i].memberId, weight })));
      rows = remaining.map((r, i) => ({ ...r, amount: amounts[i].amount }));
    } else if (type === "percentage") {
      const percentages = renormalizePercentages(remaining.map((r) => r.percentage ?? ZERO));
      rows = recalculatedRows(total, type, remaining.map((r, i) => ({ ...r, percentage: percentages[i] })));
    } else if (type === "fixed") {
      const amounts = allocateMoney(total, remaining.map((r) => ({ memberId: r.memberId, weight: r.amount })));
      rows = remaining.map((r, i) => ({ ...r, amount: amounts[i].amount }));
    } else {
      rows = recalculatedRows(total, type, remaining);
    }
    await writeSubscriptionSplits(tx, sub.id, rows);
    if (type !== sub.splitType) await tx.subscription.update({ where: { id: sub.id }, data: { splitType: type } });
  }

  const splitDefault = await tx.expenseSplitDefault.findUnique({ where: { householdId }, include: { members: true } });
  if (splitDefault?.members.some((m) => m.memberId === memberId)) {
    const rest = splitDefault.members.filter((m) => m.memberId !== memberId);
    if (!rest.length) {
      await tx.expenseSplitDefault.delete({ where: { id: splitDefault.id } });
    } else {
      await tx.expenseSplitDefaultMember.deleteMany({ where: { defaultId: splitDefault.id, memberId } });
      if (splitDefault.splitType === "percentage") {
        const percentages = renormalizePercentages(rest.map((m) => (m.percentage ? new Decimal(m.percentage) : ZERO)));
        for (const [i, m] of rest.entries()) {
          await tx.expenseSplitDefaultMember.update({ where: { id: m.id }, data: { percentage: percentages[i] } });
        }
      }
    }
  }
}

/**
 * Someone joined: add them to equal bills that were set to include new
 * people, and recalculate those bills. Running it twice changes nothing.
 */
export async function addMemberToFinanceSplits(tx: Prisma.TransactionClient, householdId: string, memberId: string) {
  const subscriptions = await tx.subscription.findMany({
    where: { householdId, includeNewMembers: true, splitType: "equal", splits: { none: { memberId } } },
    include: { splits: true },
  });
  for (const sub of subscriptions) {
    const ids = [...sub.splits.map((s) => s.memberId), memberId];
    const rows = allocateMoney(new Decimal(sub.amount), ids.map((id) => ({ memberId: id, weight: new Decimal(1) })));
    await writeSubscriptionSplits(tx, sub.id, rows.map((r) => ({ memberId: r.memberId, amount: r.amount, percentage: null, shares: null })));
  }
}

/** Find the member row first; departure helpers are keyed by user id. */
export async function removeUserFromFinanceSplits(tx: Prisma.TransactionClient, householdId: string, userId: string) {
  const member = await tx.householdMember.findFirst({ where: { householdId, userId }, select: { id: true } });
  if (member) await removeMemberFromFinanceSplits(tx, householdId, member.id);
}

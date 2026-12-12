/**
 * Pure helpers for splits that are saved and reused: recurring bills, the
 * household's default split for new expenses, and refund previews.
 *
 * Amounts are whole cents. Previews follow the API rule (`allocateMoney`):
 * floor each share, then hand the leftover cents to the largest remainders,
 * ties broken by member id. The API recalculates and is the final word.
 */
import { FULL_PERCENT_HUNDREDTHS, formatPercent, parsePercentHundredths } from "./percentageSplit";

export type BillSplitMode = "equal" | "fixed" | "percentage" | "shares";

/** One household member in the split editor. `input` means amount, percent or shares, depending on the mode. */
export interface BillSplitRow {
  memberId: string;
  included: boolean;
  input: string;
}

export interface BillSplitState {
  mode: BillSplitMode;
  rows: BillSplitRow[];
}

export type BillSplitPayload = {
  splitType: BillSplitMode;
  splits: { memberId: string; amount?: number; percentage?: number; shares?: number }[];
};

export type BillSplitCheck =
  | { ok: true; payload: BillSplitPayload; preview: Map<string, number> }
  | { ok: false; reason: "nobody" | "invalid" | "percentTotal" | "fixedTotal"; preview: Map<string, number>; differenceCents: number; totalHundredths: number };

/** Parse a money field into cents. Empty counts as 0. Null for anything else that isn't 0 or more with at most 2 decimals. */
export function parseCents(input: string): number | null {
  const trimmed = input.trim().replace(",", ".");
  if (trimmed === "") return 0;
  if (!/^\d*\.?\d{0,2}$/.test(trimmed) || trimmed === ".") return null;
  const value = Number(trimmed);
  return Number.isFinite(value) && value >= 0 ? Math.round(value * 100) : null;
}

/** Parse a shares field (0 to 1000, up to 2 decimals). Empty counts as 0. */
export function parseShares(input: string): number | null {
  const trimmed = input.trim().replace(",", ".");
  if (trimmed === "") return 0;
  if (!/^\d*\.?\d{0,2}$/.test(trimmed) || trimmed === ".") return null;
  const value = Number(trimmed);
  return Number.isFinite(value) && value >= 0 && value <= 1000 ? value : null;
}

/** Share `totalCents` by weight with the API's largest-remainder rule. */
export function allocateCents(totalCents: number, weights: { memberId: string; weight: number }[]): Map<string, number> {
  const result = new Map<string, number>();
  const sum = weights.reduce((s, w) => s + w.weight, 0);
  if (!(totalCents > 0) || !(sum > 0)) return result;
  const rows = weights.map((w) => {
    const exact = (totalCents * w.weight) / sum;
    return { memberId: w.memberId, cents: Math.floor(exact + 1e-9), remainder: exact - Math.floor(exact + 1e-9) };
  });
  const left = totalCents - rows.reduce((s, r) => s + r.cents, 0);
  const order = [...rows].sort((a, b) => b.remainder - a.remainder || a.memberId.localeCompare(b.memberId));
  for (let i = 0; i < left; i++) order[i % order.length].cents += 1;
  for (const r of rows) result.set(r.memberId, r.cents);
  return result;
}

/** Check the editor and build the API payload and a per-person preview in cents. */
export function checkBillSplit(state: BillSplitState, totalCents: number): BillSplitCheck {
  const fail = (reason: "nobody" | "invalid" | "percentTotal" | "fixedTotal", preview = new Map<string, number>(), differenceCents = 0, totalHundredths = 0): BillSplitCheck =>
    ({ ok: false, reason, preview, differenceCents, totalHundredths });

  if (state.mode === "equal") {
    const ids = state.rows.filter((r) => r.included).map((r) => r.memberId);
    if (!ids.length) return fail("nobody");
    const preview = allocateCents(totalCents, ids.map((memberId) => ({ memberId, weight: 1 })));
    return { ok: true, preview, payload: { splitType: "equal", splits: ids.map((memberId) => ({ memberId })) } };
  }
  if (state.mode === "percentage") {
    const parsed = state.rows.map((r) => ({ memberId: r.memberId, value: parsePercentHundredths(r.input) }));
    if (parsed.some((p) => p.value === null)) return fail("invalid");
    const kept = parsed.filter((p) => (p.value ?? 0) > 0) as { memberId: string; value: number }[];
    const total = kept.reduce((s, p) => s + p.value, 0);
    const preview = allocateCents(totalCents, kept.map((p) => ({ memberId: p.memberId, weight: p.value })));
    if (!kept.length) return fail("nobody");
    if (total !== FULL_PERCENT_HUNDREDTHS) return fail("percentTotal", preview, 0, total);
    return { ok: true, preview, payload: { splitType: "percentage", splits: kept.map((p) => ({ memberId: p.memberId, percentage: p.value / 100 })) } };
  }
  if (state.mode === "shares") {
    const parsed = state.rows.map((r) => ({ memberId: r.memberId, value: parseShares(r.input) }));
    if (parsed.some((p) => p.value === null)) return fail("invalid");
    const kept = parsed.filter((p) => (p.value ?? 0) > 0) as { memberId: string; value: number }[];
    if (!kept.length) return fail("nobody");
    const preview = allocateCents(totalCents, kept.map((p) => ({ memberId: p.memberId, weight: p.value })));
    return { ok: true, preview, payload: { splitType: "shares", splits: kept.map((p) => ({ memberId: p.memberId, shares: p.value })) } };
  }
  const parsed = state.rows.map((r) => ({ memberId: r.memberId, value: parseCents(r.input) }));
  if (parsed.some((p) => p.value === null)) return fail("invalid");
  const kept = parsed.filter((p) => (p.value ?? 0) > 0) as { memberId: string; value: number }[];
  const preview = new Map(kept.map((p) => [p.memberId, p.value]));
  if (!kept.length) return fail("nobody");
  const sum = kept.reduce((s, p) => s + p.value, 0);
  if (sum !== totalCents) return fail("fixedTotal", preview, totalCents - sum);
  return { ok: true, preview, payload: { splitType: "fixed", splits: kept.map((p) => ({ memberId: p.memberId, amount: p.value / 100 })) } };
}

/** A fresh editor for the given mode: everyone included, evenly. */
export function initialBillSplit(mode: BillSplitMode, memberIds: string[], totalCents: number): BillSplitState {
  if (mode === "percentage") {
    const base = Math.floor(FULL_PERCENT_HUNDREDTHS / Math.max(1, memberIds.length));
    const left = FULL_PERCENT_HUNDREDTHS - base * memberIds.length;
    return { mode, rows: memberIds.map((memberId, i) => ({ memberId, included: true, input: formatPercent(base + (i < left ? 1 : 0)) })) };
  }
  if (mode === "fixed") {
    const preview = allocateCents(totalCents, memberIds.map((memberId) => ({ memberId, weight: 1 })));
    return { mode, rows: memberIds.map((memberId) => ({ memberId, included: true, input: totalCents > 0 ? ((preview.get(memberId) ?? 0) / 100).toFixed(2) : "" })) };
  }
  return { mode, rows: memberIds.map((memberId) => ({ memberId, included: true, input: mode === "shares" ? "1" : "" })) };
}

/**
 * Turn a saved bill back into editor state. Members who aren't on the bill
 * start excluded, so editing keeps the saved people.
 */
export function billSplitFromSaved(
  splitType: string | undefined,
  splits: { memberId: string; amount: string | number; percentage?: string | number | null; shares?: string | number | null }[] | undefined,
  memberIds: string[],
): BillSplitState {
  const mode: BillSplitMode = splitType === "fixed" || splitType === "percentage" || splitType === "shares" ? splitType : "equal";
  const byId = new Map((splits ?? []).map((s) => [s.memberId, s]));
  // A bill saved before anyone was picked (or with nobody left) starts with everyone.
  const anyone = byId.size > 0;
  return {
    mode,
    rows: memberIds.map((memberId) => {
      const s = byId.get(memberId);
      const included = anyone ? !!s : true;
      if (mode === "percentage") return { memberId, included, input: s?.percentage != null ? formatPercent(Math.round(Number(s.percentage) * 100)) : "" };
      if (mode === "shares") return { memberId, included, input: s?.shares != null ? String(Number(s.shares)) : (anyone ? "0" : "1") };
      if (mode === "fixed") return { memberId, included, input: s ? Number(s.amount).toFixed(2) : "" };
      return { memberId, included, input: "" };
    }),
  };
}

/**
 * Fill the expense form from the household default. Equal between only some
 * people becomes 1 share each for them, because the form's equal mode means
 * everyone.
 */
export function expenseFormFromDefault(
  splitDefault: { splitType: string; members: { memberId: string; percentage?: string | number | null; shares?: string | number | null }[] } | null | undefined,
  memberIds: string[],
): { mode: "equal" | "percentage" | "shares"; percents: Record<string, string>; shares: Record<string, number> } | null {
  if (!splitDefault?.members?.length) return null;
  const byId = new Map(splitDefault.members.filter((m) => memberIds.includes(m.memberId)).map((m) => [m.memberId, m]));
  if (!byId.size) return null;
  if (splitDefault.splitType === "percentage") {
    const percents = Object.fromEntries(memberIds.map((id) => {
      const p = byId.get(id)?.percentage;
      return [id, p != null ? formatPercent(Math.round(Number(p) * 100)) : "0"];
    }));
    return { mode: "percentage", percents, shares: {} };
  }
  if (splitDefault.splitType === "shares" || byId.size < memberIds.length) {
    const shares = Object.fromEntries(memberIds.map((id) => {
      const m = byId.get(id);
      return [id, m ? (splitDefault.splitType === "shares" ? Math.max(0, Math.round(Number(m.shares ?? 1))) : 1) : 0];
    }));
    return { mode: "shares", percents: {}, shares };
  }
  return { mode: "equal", percents: {}, shares: {} };
}

/** Read the percentage inputs of the expense form as a default-split payload. */
export function defaultPayloadFromPercents(memberIds: string[], percents: Record<string, string>) {
  return {
    splitType: "percentage" as const,
    members: memberIds
      .map((memberId) => ({ memberId, percentage: (parsePercentHundredths(percents[memberId] ?? "") ?? 0) / 100 }))
      .filter((m) => m.percentage > 0),
  };
}

/**
 * Preview a refund: how much of it lowers each person's share. Mirrors the
 * API: "proportional" uses what is left of each share as the weight, "member"
 * puts it all on one person.
 */
export function refundPreview(
  amountCents: number,
  remaining: { memberId: string; cents: number }[],
  mode: "proportional" | "member" | "custom",
  memberId?: string,
): Map<string, number> {
  if (mode === "member") return memberId ? new Map([[memberId, amountCents]]) : new Map();
  if (mode === "custom") return new Map();
  return allocateCents(amountCents, remaining.filter((r) => r.cents > 0).map((r) => ({ memberId: r.memberId, weight: r.cents })));
}

/** A request id for create calls, so a retry after a dropped connection can't post twice. */
export function newClientRequestId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0;
    return (ch === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

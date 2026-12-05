/**
 * Pure helpers for the "By percentage" expense split. All maths runs on whole
 * hundredths of a percent (10000 = 100%) so the total the user sees matches
 * the exact sum the API checks (`Percentages must add up to 100`).
 */

export const FULL_PERCENT_HUNDREDTHS = 10000;

/**
 * Parse one percentage field into hundredths of a percent.
 * Empty input counts as 0. Returns null for anything that is not a number
 * from 0 to 100. Commas work as decimal separators. Values round to 2 decimals.
 */
export function parsePercentHundredths(input: string): number | null {
  const trimmed = input.trim().replace(",", ".");
  if (trimmed === "") return 0;
  if (!/^\d*\.?\d*$/.test(trimmed) || trimmed === ".") return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < 0 || value > 100) return null;
  return Math.round(value * 100);
}

export type PercentValidation =
  | { ok: true; totalHundredths: number }
  | { ok: false; reason: "invalid"; totalHundredths: number }
  | { ok: false; reason: "total"; totalHundredths: number };

/** Check that every field is a valid percentage and that they add up to 100. */
export function validatePercentages(inputs: string[]): PercentValidation {
  let total = 0;
  let invalid = false;
  for (const input of inputs) {
    const hundredths = parsePercentHundredths(input);
    if (hundredths === null) invalid = true;
    else total += hundredths;
  }
  if (invalid) return { ok: false, reason: "invalid", totalHundredths: total };
  if (total !== FULL_PERCENT_HUNDREDTHS) return { ok: false, reason: "total", totalHundredths: total };
  return { ok: true, totalHundredths: total };
}

/** Format hundredths of a percent for display: 3333 -> "33.33", 5000 -> "50". */
export function formatPercent(hundredths: number): string {
  const value = hundredths / 100;
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/0$/, "");
}

/**
 * Split 100% evenly between `count` people. The leftover hundredths go to the
 * first people, so 3 people get 33.34, 33.33 and 33.33.
 */
export function evenPercentages(count: number): number[] {
  if (count <= 0) return [];
  const base = Math.floor(FULL_PERCENT_HUNDREDTHS / count);
  const left = FULL_PERCENT_HUNDREDTHS - base * count;
  return Array.from({ length: count }, (_, i) => base + (i < left ? 1 : 0));
}

/**
 * Turn stored split amounts back into percentages for editing. The result
 * always adds up to exactly 100% (largest remainder wins the spare hundredths).
 */
export function percentagesFromAmounts(amounts: number[]): number[] {
  const cents = amounts.map((a) => Math.max(0, Math.round(a * 100)));
  const total = cents.reduce((s, c) => s + c, 0);
  if (total <= 0) return evenPercentages(amounts.length);
  const rows = cents.map((c, index) => {
    const exact = (c * FULL_PERCENT_HUNDREDTHS) / total;
    return { index, value: Math.floor(exact), remainder: exact - Math.floor(exact) };
  });
  let left = FULL_PERCENT_HUNDREDTHS - rows.reduce((s, r) => s + r.value, 0);
  const byRemainder = [...rows].sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (let i = 0; left > 0; i = (i + 1) % byRemainder.length, left--) byRemainder[i].value += 1;
  return rows.map((r) => r.value);
}

/**
 * Preview what each person pays, in cents, using the same rule as the API
 * (`allocateMoney`): floor each share, then hand out leftover cents by largest
 * remainder, ties broken by member id.
 */
export function previewPercentAmounts(
  totalAmount: number,
  rows: { memberId: string; hundredths: number }[],
): Map<string, number> {
  const result = new Map<string, number>();
  const totalCents = Math.round(totalAmount * 100);
  const weightSum = rows.reduce((s, r) => s + r.hundredths, 0);
  if (!(totalCents > 0) || weightSum <= 0) return result;
  const shares = rows.map((r) => {
    const exact = (totalCents * r.hundredths) / weightSum;
    return { memberId: r.memberId, cents: Math.floor(exact), remainder: exact - Math.floor(exact) };
  });
  const left = totalCents - shares.reduce((s, r) => s + r.cents, 0);
  const byRemainder = [...shares].sort((a, b) => b.remainder - a.remainder || a.memberId.localeCompare(b.memberId));
  for (let i = 0; i < left; i++) byRemainder[i].cents += 1;
  for (const s of shares) result.set(s.memberId, s.cents);
  return result;
}

/** Build the API `splits` array: members with a share above 0%. */
export function percentageSplitsPayload(rows: { memberId: string; input: string }[]): { memberId: string; percentage: number }[] {
  return rows
    .map((r) => ({ memberId: r.memberId, hundredths: parsePercentHundredths(r.input) ?? 0 }))
    .filter((r) => r.hundredths > 0)
    .map((r) => ({ memberId: r.memberId, percentage: r.hundredths / 100 }));
}

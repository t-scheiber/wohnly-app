/** Maths behind wohnly.app/rent-split-calculator.html. */

export interface RentPerson {
  room: number; // private room in square metres
  income: number; // monthly take-home pay
}

export type RentMethod = "equal" | "room" | "income" | "blend";

/**
 * Splits an amount by weight into whole cents that add up exactly. Leftover
 * cents go to the largest remainders.
 */
export function splitByWeight(amount: number, weights: number[]): number[] {
  const cents = Math.round(amount * 100);
  const total = weights.reduce((sum, w) => sum + w, 0);
  if (!(total > 0) || cents < 0) return weights.map(() => 0);
  const exact = weights.map((w) => (cents * w) / total);
  const result = exact.map(Math.floor);
  const left = cents - result.reduce((sum, c) => sum + c, 0);
  exact
    .map((value, i) => ({ i, rest: value - Math.floor(value) }))
    .sort((a, b) => b.rest - a.rest || a.i - b.i)
    .slice(0, left)
    .forEach(({ i }) => { result[i] += 1; });
  return result.map((c) => c / 100);
}

/**
 * Splits rent between flatmates.
 * - room: everyone pays for their own room plus an equal part of the shared area
 * - income: everyone pays the same share of their take-home pay
 * - blend: the midpoint between room and income
 * Returns null when the chosen method has nothing to weigh by.
 */
export function splitRent(rent: number, sharedArea: number, people: RentPerson[], method: RentMethod): number[] | null {
  if (people.length === 0 || !(rent > 0)) return null;
  const total = (values: number[]) => values.reduce((sum, v) => sum + v, 0);
  const rooms = people.map((p) => p.room + sharedArea / people.length);
  const incomes = people.map((p) => p.income);
  if ((method === "room" || method === "blend") && !(total(rooms) > 0)) return null;
  if ((method === "income" || method === "blend") && !(total(incomes) > 0)) return null;

  if (method === "equal") return splitByWeight(rent, people.map(() => 1));
  if (method === "room") return splitByWeight(rent, rooms);
  if (method === "income") return splitByWeight(rent, incomes);
  return splitByWeight(rent, people.map((_, i) => rooms[i] / total(rooms) + incomes[i] / total(incomes)));
}

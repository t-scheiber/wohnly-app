/** Maths behind wohnly.app/chore-rota-generator.html. */

export interface RotaChore {
  name: string;
  effort: number; // 1 (trivial) to 5 (major), the same scale as the app
  everyWeeks: 1 | 2 | 4;
}

export interface Rota {
  /** weeks[week][chore] is the index of the person, or null when not due */
  weeks: (number | null)[][];
  points: number[];
}

/**
 * Hands out chores week by week, heaviest first, to whoever has the fewest
 * points so far. Ties go to the person who did that chore longest ago.
 */
export function buildRota(people: number, chores: RotaChore[], weekCount: number): Rota {
  const points = Array.from({ length: people }, () => 0);
  const lastDone = chores.map(() => Array.from({ length: people }, () => -Infinity));
  const weeks: (number | null)[][] = [];
  const order = chores.map((_, i) => i).sort((a, b) => chores[b].effort - chores[a].effort || a - b);

  for (let week = 0; week < weekCount; week++) {
    const row: (number | null)[] = chores.map(() => null);
    for (const c of order) {
      if (people === 0 || week % chores[c].everyWeeks !== 0) continue;
      let best = 0;
      for (let p = 1; p < people; p++) {
        if (points[p] < points[best] || (points[p] === points[best] && lastDone[c][p] < lastDone[c][best])) best = p;
      }
      row[c] = best;
      points[best] += chores[c].effort;
      lastDone[c][best] = week;
    }
    weeks.push(row);
  }
  return { weeks, points };
}

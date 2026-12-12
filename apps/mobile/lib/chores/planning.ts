/**
 * Pure helpers behind the workload card, swap sheet and swap list. No React
 * Native imports, so the node test runner can load them.
 */
import type { ChoreSwap, ChoreWorkload, ChoreWorkloadOccurrence } from "@wohnly/shared";

export type PlanningMember = {
  id: string;
  displayName?: string | null;
  email?: string | null;
  nickname?: string | null;
};

/** Nickname first, like the rest of the app, then name, then email. */
export function personName(id: string, members: PlanningMember[], fallback: string): string {
  const m = members.find((x) => x.id === id);
  return m?.nickname || m?.displayName || m?.email || fallback;
}

/** "yyyy-MM-dd" as a local calendar day, so the weekday never shifts. */
export function dayFromKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}

export function formatTurnDate(key: string, language: string): string {
  try {
    return dayFromKey(key).toLocaleDateString(language, { weekday: "short", day: "numeric", month: "short" });
  } catch {
    return key;
  }
}

/** Turns that are free to swap: no accepted or pending swap on them yet. */
function free(o: ChoreWorkloadOccurrence) {
  return !o.swapId && !o.pendingSwapId;
}

/** My upcoming turns of one chore that I could hand over. */
export function myTurns(workload: ChoreWorkload | undefined, choreId: string, myId: string, todayKey: string) {
  return (workload?.occurrences ?? []).filter(
    (o) => o.choreId === choreId && o.date >= todayKey && o.memberIds.includes(myId) && free(o),
  );
}

/** Another member's turns I could take in return (any chore they alone do). */
export function returnTurns(
  workload: ChoreWorkload | undefined,
  memberId: string,
  myId: string,
  todayKey: string,
  exclude: { choreId: string; date: string } | null,
) {
  return (workload?.occurrences ?? []).filter(
    (o) =>
      o.date >= todayKey &&
      o.memberIds.includes(memberId) &&
      !o.memberIds.includes(myId) &&
      free(o) &&
      !(exclude && o.choreId === exclude.choreId && o.date === exclude.date),
  );
}

export type SwapRole = "incoming" | "outgoing" | "accepted" | "other";

/**
 * incoming: waiting for my answer. outgoing: I asked and wait. accepted:
 * agreed swap still ahead. other: pending between two other members.
 */
export function swapRole(swap: Pick<ChoreSwap, "status" | "requestedById" | "fromMemberId" | "toMemberId">, myId: string): SwapRole {
  if (swap.status === "accepted") return "accepted";
  if (swap.status !== "pending") return "other";
  const responder = swap.requestedById === swap.fromMemberId ? swap.toMemberId : swap.fromMemberId;
  if (responder === myId) return "incoming";
  if (swap.requestedById === myId) return "outgoing";
  return "other";
}

export type LoadBar = { memberId: string; effort: number; turns: number; share: number; isMe: boolean };

/** Bars scaled to the busiest member, busiest first, everyone listed. */
export function loadBars(workload: ChoreWorkload | undefined): LoadBar[] {
  if (!workload) return [];
  const max = Math.max(1, ...workload.members.map((m) => m.effort));
  const me = new Set(workload.people.filter((p) => p.isMe).map((p) => p.id));
  return [...workload.members]
    .sort((a, b) => b.effort - a.effort)
    .map((m) => ({ ...m, share: m.effort / max, isMe: me.has(m.memberId) }));
}

/** Who can act on the balancing suggestion: the giver asks, the taker offers. */
export function suggestionAction(
  suggestion: ChoreWorkload["suggestion"],
  myId: string | undefined,
): "ask" | "offer" | null {
  if (!suggestion || !myId) return null;
  if (suggestion.fromMemberId === myId) return "ask";
  if (suggestion.toMemberId === myId) return "offer";
  return null;
}

/** Effort with at most one decimal in the app language ("5,5" in German). */
export function formatEffort(n: number, language = "en"): string {
  const rounded = Math.round(n * 10) / 10;
  try {
    return new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(rounded);
  } catch {
    return String(rounded);
  }
}

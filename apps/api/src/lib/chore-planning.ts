/**
 * Database side of chore planning: loading a household's chores and swaps for
 * the workload projection, and completing a chore exactly once per request.
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { startOfDay } from "date-fns";
import {
  OPEN_SWAP_STATUSES,
  currentSwap,
  dayKey,
  nextTurnKey,
  projectWorkload,
  type BreakWindow,
  type WorkloadChore,
  type WorkloadSwap,
} from "./chore-workload.js";

type Db = PrismaClient | Prisma.TransactionClient;

type ChoreRow = {
  id: string;
  householdId: string;
  frequency: string;
  dayOfWeek: number | null;
  dayOfMonth: number | null;
  lastCompleted: Date | null;
  createdAt: Date;
  rotate: boolean;
  rotateIndex: number;
  effortWeight: number;
  restockEnabled: boolean;
  restockName: string | null;
  restockQuantity: string | null;
  restockEncrypted: boolean;
  restockNonce: string | null;
  restockEncryptionEpoch: number;
  assignments: { memberId: string; createdAt?: Date; id?: string }[];
};

/**
 * Rotation order of a chore's assignees: assignment createdAt, then row ID.
 * Rows written together used to share one createdAt; the ID tiebreak keeps
 * those legacy rows in the same order on every read, so rotateIndex always
 * points at the same person in the list, workload, swap and completion paths.
 */
export function assignmentOrder(): Prisma.ChoreAssignmentOrderByWithRelationInput[] {
  return [{ createdAt: "asc" }, { id: "asc" }];
}

type OrderedAssignment = { createdAt?: Date; id?: string };

export function compareAssignments(a: OrderedAssignment, b: OrderedAssignment): number {
  const byTime = (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0);
  if (byTime !== 0) return byTime;
  const idA = a.id ?? "";
  const idB = b.id ?? "";
  return idA < idB ? -1 : idA > idB ? 1 : 0;
}

/** Stable sort, so rows without IDs keep the order the database returned. */
export function sortAssignments<T extends OrderedAssignment>(assignments: readonly T[]): T[] {
  return [...assignments].sort(compareAssignments);
}

/**
 * Assignment rows in the order the person picked them. Each row gets its own
 * millisecond, because a shared default timestamp loses that order.
 */
export function orderedAssignmentRows(memberIds: readonly string[], base = new Date()) {
  return memberIds.map((memberId, i) => ({ memberId, createdAt: new Date(base.getTime() + i) }));
}

export function toWorkloadChore(chore: Omit<ChoreRow, "householdId" | `restock${string}`>): WorkloadChore {
  const assignments = sortAssignments(chore.assignments);
  return {
    id: chore.id,
    frequency: chore.frequency,
    dayOfWeek: chore.dayOfWeek,
    dayOfMonth: chore.dayOfMonth,
    lastCompleted: chore.lastCompleted,
    createdAt: chore.createdAt,
    rotate: chore.rotate,
    rotateIndex: chore.rotateIndex,
    effortWeight: chore.effortWeight,
    assigneeIds: assignments.map((a) => a.memberId),
  };
}

export async function loadOpenSwaps(db: Db, householdId: string): Promise<WorkloadSwap[]> {
  return db.choreSwap.findMany({
    where: { householdId, status: { in: [...OPEN_SWAP_STATUSES] } },
    orderBy: { occurrenceDate: "asc" },
  });
}

export async function loadBreakWindow(db: Db, householdId: string): Promise<BreakWindow | null> {
  const household = await db.household.findUnique({
    where: { id: householdId },
    select: { breakModeStart: true, breakModeEnd: true },
  });
  return household ? { start: household.breakModeStart, end: household.breakModeEnd } : null;
}

/** Chores, members, open swaps and break mode: everything a projection needs. */
export async function loadPlanningContext(db: Db, householdId: string) {
  const [rows, members, swaps, breakWindow] = await Promise.all([
    db.chore.findMany({
      where: { householdId },
      select: {
        id: true, frequency: true, dayOfWeek: true, dayOfMonth: true, lastCompleted: true,
        createdAt: true, rotate: true, rotateIndex: true, effortWeight: true,
        assignments: { select: { id: true, memberId: true, createdAt: true }, orderBy: assignmentOrder() },
      },
    }),
    db.householdMember.findMany({
      where: { householdId },
      select: { id: true, userId: true, displayName: true, email: true },
      orderBy: { joinedAt: "asc" },
    }),
    loadOpenSwaps(db, householdId),
    loadBreakWindow(db, householdId),
  ]);
  return { chores: rows.map(toWorkloadChore), members, swaps, breakWindow };
}

export type RestockResult =
  | { status: "added"; itemId: string }
  | { status: "already_listed"; itemId?: string }
  | { status: "not_configured" }
  | { status: "not_requested" };

/** Completion rows for requests with an ID are keyed by chore + request. */
export function completionIdFor(choreId: string, requestId: string) {
  return `req_${choreId}_${requestId}`;
}

/** The shopping item a completion adds is keyed by the completion. */
export function restockItemIdFor(completionId: string) {
  return `restock_${completionId}`;
}

/**
 * Look up the outcome of a completion that already ran, so a retried request
 * returns the first answer instead of logging the chore or the item twice.
 */
export async function findCompletedRequest(db: Db, choreId: string, requestId: string) {
  const completionId = completionIdFor(choreId, requestId);
  const completion = await db.choreCompletion.findUnique({ where: { id: completionId } });
  if (!completion || completion.choreId !== choreId) return null;
  let restock: RestockResult = { status: "not_requested" };
  if (completion.restockRequested) {
    const item = await db.shoppingItem.findUnique({ where: { id: restockItemIdFor(completionId) }, select: { id: true } });
    restock = item ? { status: "added", itemId: item.id } : { status: "already_listed" };
  }
  return { completion, restock };
}

/**
 * Locks the chore row until the transaction ends, then reads it again with
 * its assignments. Completions and edits of one chore take this lock first,
 * so they run one after another, each from the rotation the previous one
 * saved, and always take their row locks in the same order. Returns null when
 * the chore is gone or belongs to another household.
 */
export async function lockChore(tx: Prisma.TransactionClient, choreId: string, householdId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Chore" WHERE id = ${choreId} AND "householdId" = ${householdId} FOR UPDATE`;
  if (rows.length === 0) return null;
  return tx.chore.findFirst({
    where: { id: choreId, householdId },
    include: { assignments: { orderBy: assignmentOrder() } },
  });
}

/**
 * Locks several chore rows, one at a time in ID order, until the transaction
 * ends. Swap requests and answers take these locks before they read the
 * schedule, so a completion of the same chore runs either fully before or
 * fully after them, never in between. Completions and edits lock one chore,
 * so the shared ID order rules out deadlocks. In a serializable transaction a
 * lock that waited on a completion fails with a serialization error once that
 * completion commits; withSerializableRetry then reads the new rotation.
 * Returns false when any chore is missing or belongs to another household.
 */
export async function lockChores(tx: Prisma.TransactionClient, choreIds: readonly string[], householdId: string): Promise<boolean> {
  for (const id of [...new Set(choreIds)].sort()) {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Chore" WHERE id = ${id} AND "householdId" = ${householdId} FOR UPDATE`;
    if (rows.length === 0) return false;
  }
  return true;
}

export interface CurrentTurn {
  /** Members on the chore's current turn after swaps, as the workload shows them. */
  memberIds: string[];
  /** The accepted swap that moves this turn, and which leg of it. */
  covering: { swap: WorkloadSwap; side: "main" | "return" } | null;
}

/**
 * The chore's current turn for the chore list, from the same projection as
 * GET /api/chores/workload: the next scheduled turn with accepted swaps
 * applied, so a swapped turn stays with its taker after early completions
 * moved the rotation, on either leg, and never goes to someone who left.
 * An accepted swap whose day passed without a completion still covers the
 * turn, because the next completion fulfils it (see completeChore); the
 * projection's rules decide who that turn belongs to.
 */
export function currentTurn(
  chore: WorkloadChore,
  swaps: WorkloadSwap[],
  memberIds: string[],
  now: Date,
  breakWindow?: BreakWindow | null,
): CurrentTurn {
  const own = swaps.filter((s) => s.choreId === chore.id || s.returnChoreId === chore.id);
  const projection = projectWorkload([chore], own, memberIds, { from: now, days: 62, breakWindow });
  const next = projection.occurrences[0];
  const assignees = chore.assigneeIds;
  const scheduled = next?.scheduledMemberIds
    ?? (assignees.length === 0 ? [] : chore.rotate ? [assignees[chore.rotateIndex % assignees.length]] : [...assignees]);

  const found = currentSwap(chore.id, next?.date ?? dayKey(startOfDay(now)), own);
  const foundDate = found && (found.side === "main" ? found.swap.occurrenceDate : found.swap.returnDate);
  if (!found || (next && foundDate === next.date)) {
    if (!next) return { memberIds: scheduled, covering: null };
    const swap = next.swapId ? own.find((s) => s.id === next.swapId) : undefined;
    if (!swap) return { memberIds: next.memberIds, covering: null };
    const side = swap.choreId === chore.id && swap.occurrenceDate === next.date ? "main" : "return";
    return { memberIds: next.memberIds, covering: { swap, side } };
  }

  // An overdue swap, applied to the current turn like projectWorkload applies one.
  const [giver, taker] = found.side === "main"
    ? [found.swap.fromMemberId, found.swap.toMemberId]
    : [found.swap.toMemberId, found.swap.fromMemberId];
  if (!memberIds.includes(taker)) return { memberIds: scheduled, covering: null };
  if (scheduled.includes(giver)) return { memberIds: [...new Set(scheduled.map((m) => (m === giver ? taker : m)))], covering: found };
  if (chore.rotate && scheduled.length === 1) return { memberIds: [taker], covering: found };
  return { memberIds: scheduled, covering: null };
}

/**
 * Whether this completion uses up the swap that covers the chore's next turn.
 * A turn dated today or earlier is done now, whoever did it. A turn that is
 * still ahead counts as done early only when the member the swap gives it to
 * does it; anyone else finishing early leaves the swap waiting for its day.
 */
export function completionFulfilsSwap(
  covering: { swap: WorkloadSwap; side: "main" | "return" },
  memberId: string,
  todayKey: string,
): boolean {
  const { swap, side } = covering;
  const date = side === "main" ? swap.occurrenceDate : swap.returnDate;
  if (!date || date <= todayKey) return true;
  return memberId === (side === "main" ? swap.toMemberId : swap.fromMemberId);
}

/**
 * Logs one completion, awards points, moves the rotation on by one turn,
 * fulfils the swap that covered this turn and, when the person used the last
 * spare, copies the chore's encrypted restock item onto the shared list once.
 *
 * Pass the row lockChore returned in the same transaction: the rotation moves
 * on from the stored rotateIndex, so a stale copy would undo another
 * completion's turn.
 *
 * The rotation always advances from the scheduled member, so after a swap the
 * next turn goes to whoever would have had it anyway.
 */
export async function completeChore(
  tx: Prisma.TransactionClient,
  input: {
    chore: ChoreRow;
    memberId: string;
    userId: string;
    requestId?: string;
    lastSpare?: boolean;
    now?: Date;
  },
) {
  const { chore, memberId, userId } = input;
  const now = input.now ?? new Date();
  const wantsRestock = input.lastSpare === true;
  const canRestock = chore.restockEnabled && !!chore.restockName;

  const completion = await tx.choreCompletion.create({
    data: {
      ...(input.requestId && { id: completionIdFor(chore.id, input.requestId) }),
      choreId: chore.id,
      memberId,
      effortWeight: chore.effortWeight,
      restockRequested: wantsRestock && canRestock,
      completedAt: now,
    },
  });

  await tx.householdMember.update({
    where: { id: memberId },
    data: { points: { increment: chore.effortWeight * 10 } },
  });

  const [swaps, breakWindow] = await Promise.all([
    tx.choreSwap.findMany({
      where: {
        householdId: chore.householdId,
        status: "accepted",
        OR: [{ choreId: chore.id, fulfilledAt: null }, { returnChoreId: chore.id, returnFulfilledAt: null }],
      },
    }),
    loadBreakWindow(tx, chore.householdId),
  ]);
  const turnKey = nextTurnKey(toWorkloadChore(chore), now, breakWindow);
  const found = currentSwap(chore.id, turnKey, swaps);
  const covering = found && completionFulfilsSwap(found, memberId, dayKey(now)) ? found : null;
  if (covering) {
    await tx.choreSwap.update({
      where: { id: covering.swap.id },
      data: covering.side === "main" ? { fulfilledAt: now } : { returnFulfilledAt: now },
    });
  }

  const updated = await tx.chore.update({
    where: { id: chore.id },
    data: {
      lastCompleted: now,
      lastDoneBy: userId,
      ...(chore.rotate && chore.assignments.length > 0 && {
        rotateIndex: (chore.rotateIndex + 1) % chore.assignments.length,
      }),
    },
    include: { assignments: { include: { member: true }, orderBy: assignmentOrder() } },
  });

  let restock: RestockResult = { status: "not_requested" };
  if (wantsRestock && !canRestock) restock = { status: "not_configured" };
  if (wantsRestock && canRestock) {
    // One open item per chore: a second "last spare" before anyone bought the
    // first one shouldn't put the same thing on the list twice.
    const open = await tx.shoppingItem.findFirst({
      where: { householdId: chore.householdId, sourceChoreId: chore.id, checked: false, isPersonal: false },
      select: { id: true },
    });
    if (open) {
      restock = { status: "already_listed", itemId: open.id };
    } else {
      // The stored restock name is already a shopping item cipher (same key,
      // nonce and plaintext), so the server copies it without decrypting.
      const item = await tx.shoppingItem.create({
        data: {
          id: restockItemIdFor(completion.id),
          householdId: chore.householdId,
          name: chore.restockName!,
          quantity: chore.restockQuantity,
          isPersonal: false,
          addedBy: userId,
          encrypted: chore.restockEncrypted,
          nonce: chore.restockEncrypted ? chore.restockNonce : null,
          encryptionEpoch: chore.restockEncryptionEpoch,
          sourceChoreId: chore.id,
        },
        select: { id: true },
      });
      restock = { status: "added", itemId: item.id };
    }
  }

  return { completion, chore: updated, restock, swapId: covering?.swap.id ?? null };
}

export function isUniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "P2002";
}

/**
 * PostgreSQL aborted the transaction for a concurrent write or a deadlock
 * (40001, 40P01). Prisma reports that as P2034, except from raw queries such
 * as the chore row locks, which fail with P2010 and the driver's error kind.
 */
export function isSerializationFailure(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const { code, meta } = err as { code?: string; meta?: { driverAdapterError?: { cause?: { kind?: string; originalCode?: string } } } };
  if (code === "P2034") return true;
  if (code !== "P2010") return false;
  const cause = meta?.driverAdapterError?.cause;
  return cause?.kind === "TransactionWriteConflict" || cause?.originalCode === "40001" || cause?.originalCode === "40P01";
}

export const SERIALIZABLE_ATTEMPTS = 3;

/**
 * Runs a serializable transaction and runs it again when PostgreSQL aborts it
 * for a concurrent write (P2034). Each attempt reads fresh rows, so a request
 * that lost a race to an identical one finds the winner's row and can answer
 * as a duplicate. Rethrows the last serialization failure when every attempt
 * loses, and any other error at once.
 */
export async function withSerializableRetry<T>(
  db: PrismaClient,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  attempts = SERIALIZABLE_ATTEMPTS,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await db.$transaction(fn, { isolationLevel: "Serializable" });
    } catch (err) {
      if (!isSerializationFailure(err) || attempt >= attempts) throw err;
      await new Promise((resolve) => setTimeout(resolve, 5 + Math.floor(Math.random() * 20) * attempt));
    }
  }
}

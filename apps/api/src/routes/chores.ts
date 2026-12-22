import { readBody, requireHouseholdMembers } from "../lib/request-validation.js";
import { choreSchemas, restockData } from "../lib/chore-validation.js";
import {
  assignmentOrder,
  completeChore,
  currentTurn,
  findCompletedRequest,
  isSerializationFailure,
  isUniqueViolation,
  loadBreakWindow,
  loadOpenSwaps,
  loadPlanningContext,
  lockChore,
  lockChores,
  orderedAssignmentRows,
  sortAssignments,
  toWorkloadChore,
  withSerializableRetry,
} from "../lib/chore-planning.js";
import {
  MAX_SWAP_DAYS_AHEAD,
  checkSwap,
  dayKey,
  projectWorkload,
  suggestBalance,
} from "../lib/chore-workload.js";
import { Hono } from "hono";
import type { Prisma } from "@prisma/client";
import { requireAuth } from "../middleware/auth.js";
import { prisma } from "../lib/prisma.js";
import { resolveMemberDisplayName } from "../lib/member-name.js";
import type { AppEnv } from "../types.js";

const app = new Hono<AppEnv>();
app.use("*", requireAuth);

const memberSelect = { id: true, userId: true, displayName: true, email: true, user: { select: { name: true } } } as const;

/** Notification text falls back to the account name, never to an email address. */
async function memberName(member: { userId: string; displayName: string | null }) {
  const user = await prisma.user.findUnique({ where: { id: member.userId }, select: { name: true } });
  return resolveMemberDisplayName({ displayName: member.displayName, user });
}

/** The member who answers a swap: whichever side didn't ask. */
function swapResponderId(swap: { requestedById: string; fromMemberId: string; toMemberId: string }) {
  return swap.requestedById === swap.fromMemberId ? swap.toMemberId : swap.fromMemberId;
}

const SWAP_CONFLICT = { error: "Someone changed this turn at the same time. Try again.", code: "conflict" } as const;

/**
 * Swap notifications never carry the chore title: titles are usually
 * encrypted, and push text passes through Apple and Google.
 */
async function notifySwap(targetUserId: string, kind: "request" | "accepted" | "declined", from: { userId: string; displayName: string | null }, swapId: string) {
  try {
    const fromName = await memberName(from);
    const target = await prisma.user.findUnique({ where: { id: targetUserId }, select: { lang: true } });
    const de = target?.lang === "de";
    const text = {
      request: de
        ? { title: "Tausch angefragt", body: `${fromName} fragt, ob du einen Haushaltsdienst übernimmst.` }
        : { title: "Chore swap request", body: `${fromName} asked you to take over a chore.` },
      accepted: de
        ? { title: "Tausch angenommen", body: `${fromName} hat deinem Tausch zugestimmt.` }
        : { title: "Swap accepted", body: `${fromName} agreed to your chore swap.` },
      declined: de
        ? { title: "Tausch abgelehnt", body: `${fromName} hat den Tausch abgelehnt.` }
        : { title: "Swap declined", body: `${fromName} declined your chore swap.` },
    }[kind];
    const { sendPushNotification } = await import("../lib/push.js");
    await sendPushNotification(targetUserId, { ...text, data: { type: "chore_swap", swapId, url: "/chores" } });
  } catch {
    // Push is best effort; the swap itself is already saved.
  }
}

// GET /api/chores
app.get("/", async (c) => {
  const userId = c.get("userId") as string;

  const member = await prisma.householdMember.findFirst({ where: { userId } });
  if (!member) return c.json({ error: "No household" }, 400);

  const [chores, swaps, breakWindow, members] = await Promise.all([
    prisma.chore.findMany({
      where: { householdId: member.householdId },
      include: {
        assignments: { include: { member: true }, orderBy: assignmentOrder() },
        restockImage: { select: { choreId: true } },
      },
      orderBy: [{ frequency: "asc" }, { createdAt: "desc" }],
    }),
    loadOpenSwaps(prisma, member.householdId),
    loadBreakWindow(prisma, member.householdId),
    prisma.householdMember.findMany({ where: { householdId: member.householdId } }),
  ]);
  const membersById = new Map(members.map((m) => [m.id, m]));
  const memberIds = members.map((m) => m.id);
  const now = new Date();

  // Map DB fields to client-expected names and add rotation and swap info.
  // currentTurn reads the workload projection, so the list and
  // GET /workload agree on who has the next turn and which swap moved it.
  const enriched = chores.map(({ restockImage, ...stored }) => {
    const chore = { ...stored, assignments: sortAssignments(stored.assignments) };
    const turn = chore.assignments.length > 0
      ? currentTurn(toWorkloadChore(chore), swaps, memberIds, now, breakWindow)
      : { memberIds: [], covering: null };
    const covering = turn.covering;
    const currentId = chore.rotate ? turn.memberIds[0] : undefined;
    const currentAssignee = currentId
      ? chore.assignments.find((a) => a.memberId === currentId)?.member ?? membersById.get(currentId) ?? null
      : null;
    return {
      ...chore,
      lastDone: chore.lastCompleted,
      currentAssignee,
      hasRestockImage: !!restockImage,
      currentSwap: covering
        ? {
            id: covering.swap.id,
            side: covering.side,
            date: covering.side === "main" ? covering.swap.occurrenceDate : covering.swap.returnDate,
            fromMemberId: covering.swap.fromMemberId,
            toMemberId: covering.swap.toMemberId,
          }
        : null,
    };
  });

  return c.json({ chores: enriched });
});

// POST /api/chores
app.post("/", async (c) => {
  const userId = c.get("userId") as string;
  const body = await readBody(c, choreSchemas.chore);

  const { title, description, frequency, dayOfWeek, dayOfMonth, rotate, effortWeight, assigneeIds, encrypted, nonce, encryptionEpoch } = body;
  if (!title?.trim()) return c.json({ error: "Title is required" }, 400);
  if (!frequency) return c.json({ error: "Frequency is required" }, 400);

  const member = await prisma.householdMember.findFirst({ where: { userId } });
  if (!member) return c.json({ error: "No household" }, 400);

  await requireHouseholdMembers(member.householdId, assigneeIds);
  const restock = restockData(body);

  const chore = await prisma.chore.create({
    data: {
      householdId: member.householdId,
      title: encrypted ? title : title.trim(),
      description: encrypted ? (description || null) : (description?.trim() || null),
      encrypted: !!encrypted,
      nonce: nonce || null,
      encryptionEpoch: encryptionEpoch ?? 1,
      frequency,
      dayOfWeek: dayOfWeek ?? null,
      dayOfMonth: dayOfMonth ?? null,
      rotate: !!rotate,
      effortWeight: effortWeight ?? 2,
      ...restock,
      assignments: assigneeIds?.length
        ? { create: orderedAssignmentRows(assigneeIds) }
        : undefined,
    },
    include: { assignments: { include: { member: true }, orderBy: assignmentOrder() } },
  });

  return c.json({ success: true, chore }, 201);
});

// GET /api/chores/workload?days=7 — upcoming effort per member and one balancing suggestion
app.get("/workload", async (c) => {
  const userId = c.get("userId") as string;
  const days = c.req.query("days") === "14" ? 14 : 7;

  const member = await prisma.householdMember.findFirst({ where: { userId } });
  if (!member) return c.json({ error: "No household" }, 400);

  const context = await loadPlanningContext(prisma, member.householdId);
  const now = new Date();
  const projection = projectWorkload(context.chores, context.swaps, context.members.map((m) => m.id), {
    from: now,
    days,
    breakWindow: context.breakWindow,
  });
  const suggestion = suggestBalance(projection, context.chores, { todayKey: dayKey(now) });

  return c.json({
    ...projection,
    days,
    suggestion,
    people: context.members.map((m) => ({ id: m.id, displayName: m.displayName, email: m.email, isMe: m.id === member.id })),
  });
});

// GET /api/chores/swaps — open swap requests and accepted swaps still ahead
app.get("/swaps", async (c) => {
  const userId = c.get("userId") as string;

  const member = await prisma.householdMember.findFirst({ where: { userId } });
  if (!member) return c.json({ error: "No household" }, 400);

  const today = dayKey(new Date());
  const swaps = await prisma.choreSwap.findMany({
    where: {
      householdId: member.householdId,
      OR: [
        { status: "pending", occurrenceDate: { gte: today } },
        { status: "accepted", fulfilledAt: null, occurrenceDate: { gte: today } },
        { status: "accepted", returnFulfilledAt: null, returnDate: { gte: today } },
      ],
    },
    include: { fromMember: { select: memberSelect }, toMember: { select: memberSelect } },
    orderBy: { occurrenceDate: "asc" },
  });

  return c.json({ swaps, myMemberId: member.id });
});

// POST /api/chores/swaps — ask another member to take one turn (they must accept)
app.post("/swaps", async (c) => {
  const userId = c.get("userId") as string;
  const body = await readBody(c, choreSchemas.swap);

  const member = await prisma.householdMember.findFirst({ where: { userId } });
  if (!member) return c.json({ error: "No household" }, 400);
  if (member.id !== body.fromMemberId && member.id !== body.toMemberId) {
    return c.json({ error: "You can only swap your own turns" }, 403);
  }
  await requireHouseholdMembers(member.householdId, [...new Set([body.fromMemberId, body.toMemberId])]);
  const choreIds = [...new Set([body.choreId, body.returnChoreId].filter((id): id is string => !!id))];
  const owned = await prisma.chore.count({ where: { id: { in: choreIds }, householdId: member.householdId } });
  if (owned !== choreIds.length) return c.json({ error: "Chore not found" }, 404);

  const returnChoreId = body.returnChoreId || null;
  const returnDate = body.returnDate || null;

  // The same member asking for the same turn again: a retry, a double tap, or
  // two copies of one request that raced each other.
  const findSame = (db: Pick<Prisma.TransactionClient, "choreSwap">) => db.choreSwap.findFirst({
    where: {
      householdId: member.householdId, choreId: body.choreId, occurrenceDate: body.date,
      fromMemberId: body.fromMemberId, toMemberId: body.toMemberId, requestedById: member.id,
      returnChoreId, returnDate, status: { in: ["pending", "accepted"] },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });

  try {
    const result = await withSerializableRetry(prisma, async (tx) => {
      // Same chore locks as a completion, taken before reading the schedule,
      // so the check below sees the rotation after any completion in flight.
      if (!(await lockChores(tx, choreIds, member.householdId))) return { error: "not_a_turn" as const };
      // A retried request finds the swap it already created.
      const same = await findSame(tx);
      if (same) return { swap: same, duplicate: true as const };

      const context = await loadPlanningContext(tx, member.householdId);
      const projection = projectWorkload(context.chores, context.swaps, context.members.map((m) => m.id), {
        from: new Date(), days: MAX_SWAP_DAYS_AHEAD + 1, breakWindow: context.breakWindow,
      });
      const check = checkSwap(projection, { ...body, occurrenceDate: body.date, returnChoreId, returnDate });
      if (!check.ok) return { error: check.reason };

      const swap = await tx.choreSwap.create({
        data: {
          householdId: member.householdId,
          choreId: body.choreId,
          occurrenceDate: body.date,
          fromMemberId: body.fromMemberId,
          toMemberId: body.toMemberId,
          returnChoreId,
          returnDate,
          requestedById: member.id,
        },
      });
      return { swap, duplicate: false as const };
    });

    if ("error" in result) return c.json({ error: "This turn can't be swapped", code: result.error }, 409);
    if (!result.duplicate) {
      const responderId = swapResponderId(result.swap);
      const responder = await prisma.householdMember.findUnique({ where: { id: responderId }, select: { userId: true } });
      if (responder) await notifySwap(responder.userId, "request", member, result.swap.id);
    }
    return c.json({ success: true, swap: result.swap, duplicate: result.duplicate }, result.duplicate ? 200 : 201);
  } catch (err) {
    if (!isSerializationFailure(err)) throw err;
    // Every attempt lost to a concurrent write. If the winner saved this same
    // request, the person's swap exists: answer as a duplicate, without a push.
    const same = await findSame(prisma);
    if (same) return c.json({ success: true, swap: same, duplicate: true }, 200);
    return c.json(SWAP_CONFLICT, 409);
  }
});

// POST /api/chores/swaps/:swapId/respond — the asked member accepts or declines
app.post("/swaps/:swapId/respond", async (c) => {
  const userId = c.get("userId") as string;
  const swapId = c.req.param("swapId");
  const { accept } = await readBody(c, choreSchemas.swapResponse);

  const member = await prisma.householdMember.findFirst({ where: { userId } });
  if (!member) return c.json({ error: "No household" }, 400);

  const target = accept ? "accepted" : "declined";

  try {
    // A retry after a lost race reads the swap again: an identical answer that
    // got in first makes this one a duplicate, an opposite one a 409.
    const result = await withSerializableRetry(prisma, async (tx) => {
      const swap = await tx.choreSwap.findFirst({ where: { id: swapId, householdId: member.householdId } });
      if (!swap) return { status: 404 as const, error: "Swap not found" };
      if (member.id !== swapResponderId(swap)) return { status: 403 as const, error: "Only the asked member can answer" };

      if (swap.status === target) return { swap, duplicate: true };
      if (swap.status !== "pending") return { status: 409 as const, error: "This request was already answered or withdrawn", code: swap.status };
      if (swap.occurrenceDate < dayKey(new Date())) return { status: 409 as const, error: "This turn has passed", code: "expired" };

      if (accept) {
        // Lock the swapped chores like a completion does: a completion of the
        // same turn then either runs first (and this check sees it) or waits
        // for this answer and fulfils the accepted swap.
        const choreIds = [swap.choreId, swap.returnChoreId].filter((id): id is string => !!id);
        if (!(await lockChores(tx, choreIds, member.householdId))) return { status: 404 as const, error: "Swap not found" };
        // The rotation may have moved since the request; only accept a turn that still fits.
        const context = await loadPlanningContext(tx, member.householdId);
        const projection = projectWorkload(context.chores, context.swaps, context.members.map((m) => m.id), {
          from: new Date(), days: MAX_SWAP_DAYS_AHEAD + 1, breakWindow: context.breakWindow, ignoreSwapId: swap.id,
        });
        const check = checkSwap(projection, swap);
        if (!check.ok) return { status: 409 as const, error: "The schedule changed since this request", code: check.reason };
      }

      const updated = await tx.choreSwap.update({ where: { id: swap.id }, data: { status: target, respondedAt: new Date() } });
      return { swap: updated, duplicate: false };
    });

    if ("error" in result) return c.json({ error: result.error, code: result.code }, result.status);
    if (!result.duplicate) {
      const requester = await prisma.householdMember.findUnique({ where: { id: result.swap.requestedById }, select: { userId: true } });
      if (requester) await notifySwap(requester.userId, accept ? "accepted" : "declined", member, result.swap.id);
    }
    return c.json({ success: true, swap: result.swap, duplicate: result.duplicate });
  } catch (err) {
    if (!isSerializationFailure(err)) throw err;
    const swap = await prisma.choreSwap.findFirst({ where: { id: swapId, householdId: member.householdId } });
    if (swap && member.id === swapResponderId(swap) && swap.status === target) {
      return c.json({ success: true, swap, duplicate: true });
    }
    return c.json(SWAP_CONFLICT, 409);
  }
});

// POST /api/chores/swaps/:swapId/cancel — the requester withdraws an unanswered request
app.post("/swaps/:swapId/cancel", async (c) => {
  const userId = c.get("userId") as string;
  const swapId = c.req.param("swapId");

  const member = await prisma.householdMember.findFirst({ where: { userId } });
  if (!member) return c.json({ error: "No household" }, 400);

  const swap = await prisma.choreSwap.findFirst({ where: { id: swapId, householdId: member.householdId } });
  if (!swap) return c.json({ error: "Swap not found" }, 404);
  if (swap.requestedById !== member.id) return c.json({ error: "Only the requester can withdraw" }, 403);
  if (swap.status === "cancelled") return c.json({ success: true, swap, duplicate: true });

  const { count } = await prisma.choreSwap.updateMany({
    where: { id: swap.id, status: "pending" },
    data: { status: "cancelled", respondedAt: new Date() },
  });
  if (count === 0) {
    // A simultaneous withdraw of the same request got there first.
    const current = await prisma.choreSwap.findFirst({ where: { id: swap.id, householdId: member.householdId } });
    if (current?.status === "cancelled") return c.json({ success: true, swap: current, duplicate: true });
    return c.json({ error: "Only unanswered requests can be withdrawn", code: current?.status ?? swap.status }, 409);
  }
  return c.json({ success: true, swap: { ...swap, status: "cancelled" }, duplicate: false });
});

// POST /api/chores/:id/complete — idempotent completion with the optional "last spare" answer
app.post("/:id/complete", async (c) => {
  const userId = c.get("userId") as string;
  const choreId = c.req.param("id");
  const { requestId, lastSpare } = await readBody(c, choreSchemas.complete);

  const member = await prisma.householdMember.findFirst({ where: { userId } });
  if (!member) return c.json({ error: "No household" }, 400);

  // The first answer to a request, read in the same household scope as the chore.
  const replay = async (db: Prisma.TransactionClient) => {
    const done = await findCompletedRequest(db, choreId, requestId);
    if (!done) return null;
    const chore = await db.chore.findFirst({
      where: { id: choreId, householdId: member.householdId },
      include: { assignments: { include: { member: true }, orderBy: assignmentOrder() } },
    });
    return chore ? { duplicate: true, chore, restock: done.restock } : null;
  };

  try {
    // Completions of one chore wait for each other on the row lock, then read
    // the rotation, swaps and open restock item the previous one committed.
    const result = await prisma.$transaction(async (tx) => {
      const chore = await lockChore(tx, choreId, member.householdId);
      if (!chore) return null;
      const earlier = await replay(tx);
      if (earlier) return earlier;
      const done = await completeChore(tx, { chore, memberId: member.id, userId, requestId, lastSpare });
      return { duplicate: false, chore: done.chore, restock: done.restock };
    });
    if (!result) return c.json({ error: "Chore not found" }, 404);
    return c.json({ success: true, ...result });
  } catch (err) {
    // Two copies of the same request raced past the lock; the other one won.
    if (isUniqueViolation(err)) {
      const raced = await replay(prisma);
      if (raced) return c.json({ success: true, ...raced });
    }
    throw err;
  }
});

// PATCH /api/chores/:id
app.patch("/:id", async (c) => {
  const userId = c.get("userId") as string;
  const choreId = c.req.param("id");
  const body = await readBody(c, choreSchemas.chorePatch);

  const member = await prisma.householdMember.findFirst({ where: { userId } });
  if (!member) return c.json({ error: "No household" }, 400);

  const existing = await prisma.chore.findFirst({
    where: { id: choreId, householdId: member.householdId },
    include: { assignments: { orderBy: assignmentOrder() } },
  });
  if (!existing) return c.json({ error: "Chore not found" }, 404);

  const { title, description, frequency, dayOfWeek, dayOfMonth, rotate, effortWeight, completed, assigneeIds, encrypted, nonce, encryptionEpoch } = body;

  await requireHouseholdMembers(member.householdId, assigneeIds);
  const restock = restockData(body, existing);

  const chore = await prisma.$transaction(async (tx) => {
    // Same lock as POST /complete, so an edit and a completion of this chore
    // never interleave and a completion moves on from the stored rotation.
    const current = await lockChore(tx, choreId, member.householdId);
    if (!current) return null;

    // Older apps complete through PATCH. Same bookkeeping, without the restock question.
    if (completed === true) {
      await completeChore(tx, { chore: current, memberId: member.id, userId });
    }

    if (assigneeIds !== undefined) {
      await tx.choreAssignment.deleteMany({ where: { choreId } });
      if (assigneeIds.length > 0) {
        // Explicit, distinct timestamps keep the order the person picked.
        await tx.choreAssignment.createMany({
          data: orderedAssignmentRows(assigneeIds).map((row) => ({ choreId, ...row })),
        });
      }
    }

    return tx.chore.update({
      where: { id: choreId },
      data: {
        ...(title !== undefined && { title: encrypted ? title : title.trim() }),
        ...(description !== undefined && { description: encrypted ? (description || null) : (description?.trim() || null) }),
        ...(encrypted !== undefined && { encrypted }),
        ...(nonce !== undefined && { nonce: nonce || null }),
        ...(encryptionEpoch !== undefined && { encryptionEpoch }),
        ...(frequency !== undefined && { frequency }),
        ...(dayOfWeek !== undefined && { dayOfWeek }),
        ...(dayOfMonth !== undefined && { dayOfMonth }),
        ...(rotate !== undefined && { rotate }),
        ...(effortWeight !== undefined && { effortWeight }),
        ...(completed === false && { lastCompleted: new Date(), lastDoneBy: userId }),
        ...restock,
      },
      include: { assignments: { include: { member: true }, orderBy: assignmentOrder() } },
    });
  });

  if (!chore) return c.json({ error: "Chore not found" }, 404);
  return c.json({ success: true, chore });
});

// DELETE /api/chores/:id
app.delete("/:id", async (c) => {
  const userId = c.get("userId") as string;
  const choreId = c.req.param("id");

  const member = await prisma.householdMember.findFirst({ where: { userId } });
  if (!member) return c.json({ error: "No household" }, 400);

  const existing = await prisma.chore.findFirst({
    where: { id: choreId, householdId: member.householdId },
  });
  if (!existing) return c.json({ error: "Chore not found" }, 404);

  await prisma.chore.delete({ where: { id: choreId } });
  return c.json({ success: true });
});

// GET /api/chores/:id/restock-image — encrypted reference photo for the restock item
app.get("/:id/restock-image", async (c) => {
  const userId = c.get("userId") as string;
  const choreId = c.req.param("id");

  const member = await prisma.householdMember.findFirst({ where: { userId } });
  if (!member) return c.json({ error: "No household" }, 400);

  const image = await prisma.choreRestockImage.findFirst({
    where: { choreId, chore: { householdId: member.householdId } },
  });
  if (!image) return c.json({ error: "No photo" }, 404);
  return c.json({ image });
});

// PUT /api/chores/:id/restock-image — store a photo the app already encrypted
app.put("/:id/restock-image", async (c) => {
  const userId = c.get("userId") as string;
  const choreId = c.req.param("id");
  const body = await readBody(c, choreSchemas.restockImage);

  const member = await prisma.householdMember.findFirst({ where: { userId } });
  if (!member) return c.json({ error: "No household" }, 400);

  const chore = await prisma.chore.findFirst({ where: { id: choreId, householdId: member.householdId }, select: { id: true } });
  if (!chore) return c.json({ error: "Chore not found" }, 404);

  const data = { content: body.content, mimeType: body.mimeType, nonce: body.nonce, encryptionEpoch: body.encryptionEpoch };
  await prisma.choreRestockImage.upsert({ where: { choreId }, create: { choreId, ...data }, update: data });
  return c.json({ success: true });
});

// DELETE /api/chores/:id/restock-image
app.delete("/:id/restock-image", async (c) => {
  const userId = c.get("userId") as string;
  const choreId = c.req.param("id");

  const member = await prisma.householdMember.findFirst({ where: { userId } });
  if (!member) return c.json({ error: "No household" }, 400);

  const chore = await prisma.chore.findFirst({ where: { id: choreId, householdId: member.householdId }, select: { id: true } });
  if (!chore) return c.json({ error: "Chore not found" }, 404);

  await prisma.choreRestockImage.deleteMany({ where: { choreId } });
  return c.json({ success: true });
});

// GET /api/chores/analytics — Fair labor distribution analytics
app.get("/analytics", async (c) => {
  const userId = c.get("userId") as string;
  const period = c.req.query("period") || "month"; // week | month | all

  const member = await prisma.householdMember.findFirst({ where: { userId } });
  if (!member) return c.json({ error: "No household" }, 400);

  // Calculate date range
  const now = new Date();
  let since: Date | undefined;
  if (period === "week") {
    since = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  } else if (period === "month") {
    since = new Date(now.getFullYear(), now.getMonth(), 1);
  }
  // "all" = no date filter

  const completions = await prisma.choreCompletion.findMany({
    where: {
      chore: { householdId: member.householdId },
      ...(since && { completedAt: { gte: since } }),
    },
    include: { member: true },
  });

  // Aggregate per member
  const memberStats = new Map<string, { memberId: string; displayName: string; completions: number; effortPoints: number }>();

  for (const comp of completions) {
    const key = comp.memberId;
    const existing = memberStats.get(key) ?? {
      memberId: comp.memberId,
      displayName: comp.member.displayName || comp.member.email || "Member",
      completions: 0,
      effortPoints: 0,
    };
    existing.completions++;
    existing.effortPoints += comp.effortWeight;
    memberStats.set(key, existing);
  }

  const totalEffort = [...memberStats.values()].reduce((s, m) => s + m.effortPoints, 0);

  const members = [...memberStats.values()].map((m) => ({
    ...m,
    percentage: totalEffort > 0 ? Math.round((m.effortPoints / totalEffort) * 100) : 0,
  }));

  // Sort by effort points descending
  members.sort((a, b) => b.effortPoints - a.effortPoints);

  return c.json({ members, period, totalEffort });
});

// POST /api/chores/:id/nudge — Send reminder to assignees
app.post("/:id/nudge", async (c) => {
  const userId = c.get("userId") as string;
  const choreId = c.req.param("id");

  const member = await prisma.householdMember.findFirst({ where: { userId } });
  if (!member) return c.json({ error: "No household" }, 400);

  const chore = await prisma.chore.findFirst({
    where: { id: choreId, householdId: member.householdId },
    include: { assignments: { include: { member: true } } },
  });
  if (!chore) return c.json({ error: "Chore not found" }, 404);

  // Remind only the people whose turn it is. In a rotation the others have
  // nothing to do yet.
  const [swaps, breakWindow, members] = await Promise.all([
    loadOpenSwaps(prisma, member.householdId),
    loadBreakWindow(prisma, member.householdId),
    prisma.householdMember.findMany({ where: { householdId: member.householdId }, include: { user: { select: { lang: true } } } }),
  ]);
  const assignments = sortAssignments(chore.assignments);
  const turn = assignments.length > 0
    ? currentTurn(toWorkloadChore({ ...chore, assignments }), swaps, members.map((m) => m.id), new Date(), breakWindow).memberIds
    : [];
  const targets = members.filter((m) => turn.includes(m.id) && m.userId !== userId);

  if (targets.length === 0) {
    return c.json({ error: "No other members to nudge", code: "nobody_to_nudge" }, 400);
  }

  // Import push helper dynamically to avoid circular deps
  try {
    const { sendPushNotification } = await import("../lib/push.js");
    const senderName = await memberName(member);

    for (const target of targets) {
      const de = target.user.lang === "de";
      const choreTitle = chore.encrypted ? null : chore.title;
      await sendPushNotification(target.userId, {
        title: de ? "Erinnerung an einen Haushaltsdienst" : "Chore reminder",
        body: de
          ? `${senderName} erinnert dich an ${choreTitle ? `"${choreTitle}"` : "einen Haushaltsdienst"}.`
          : `${senderName} reminded you about ${choreTitle ?? "a chore"}`,
        data: { type: "chore_nudge", choreId },
      });
    }
  } catch {
    // Push not available, ignore silently
  }

  return c.json({ success: true, nudgedCount: targets.length });
});

export default app;

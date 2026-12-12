import { Hono } from "hono";
import { Decimal } from "@prisma/client-runtime-utils";
import { requireAuth } from "../middleware/auth.js";
import { prisma } from "../lib/prisma.js";
import { readBody, schemas, badRequest } from "../lib/request-validation.js";
import { planDeposit, planRefund, refundableShares, type RefundMode } from "../lib/expense-credits.js";
import type { AppEnv } from "../types.js";

/**
 * Refunds, bottle deposits and the household's default split.
 *
 *   GET    /api/finance/credits
 *   POST   /api/finance/credits/refund     money back for (part of) a purchase
 *   POST   /api/finance/credits/deposit    bottle deposit or other shared credit
 *   PATCH  /api/finance/credits/:id
 *   DELETE /api/finance/credits/:id
 *   GET    /api/finance/refundable/:expenseId
 *   GET    /api/finance/split-default
 *   PUT    /api/finance/split-default
 *   DELETE /api/finance/split-default
 */
const app = new Hono<AppEnv>();
app.use("*", requireAuth);

const creditInclude = { splits: true } as const;

async function currentMember(userId: string) {
  const member = await prisma.householdMember.findFirst({ where: { userId } });
  if (!member) badRequest("No household");
  return member!;
}

function isUniqueViolation(err: unknown) {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "P2002";
}

/** Retries with the same client request id get the first credit back. */
async function findReplay(householdId: string, clientRequestId?: string) {
  if (!clientRequestId) return null;
  return prisma.expenseCredit.findUnique({
    where: { householdId_clientRequestId: { householdId, clientRequestId } },
    include: creditInclude,
  });
}

type Replay = NonNullable<Awaited<ReturnType<typeof findReplay>>>;

/**
 * A stored refund may only be handed back for the same request: same purchase
 * and same amount. Anything else reusing the id is refused, never replayed.
 */
function matchingRefund(replay: Replay, body: { expenseId: string; amount: number }) {
  if (replay.kind !== "refund" || replay.expenseId !== body.expenseId || !new Decimal(replay.amount).eq(new Decimal(body.amount))) {
    badRequest("This request id was already used for something else");
  }
  return replay;
}

async function requireReceiver(householdId: string, userId: string) {
  const receiver = await prisma.householdMember.findFirst({ where: { householdId, userId }, select: { id: true } });
  if (!receiver) badRequest("The person who got the money must belong to this household");
}

/** Lock the purchase row so two refunds for it can't both pass the limit check. */
async function lockExpense(tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0], expenseId: string, householdId: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "Expense" WHERE id = ${expenseId} AND "householdId" = ${householdId} FOR UPDATE`;
  if (!rows.length) return null;
  return tx.expense.findUnique({ where: { id: expenseId }, include: { splits: true } });
}

const textFields = (body: { title?: string; description?: string | null; encrypted?: boolean }) => ({
  ...(body.title !== undefined && { title: body.encrypted ? body.title : body.title.trim() }),
  ...(body.description !== undefined && { description: body.encrypted ? (body.description || null) : (body.description?.trim() || null) }),
});

// GET /api/finance/credits
app.get("/credits", async (c) => {
  const member = await currentMember(c.get("userId"));
  const credits = await prisma.expenseCredit.findMany({
    where: { householdId: member.householdId },
    include: creditInclude,
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
  });
  return c.json({ credits });
});

// GET /api/finance/refundable/:expenseId — what is left to refund, per person
app.get("/refundable/:expenseId", async (c) => {
  const member = await currentMember(c.get("userId"));
  const expense = await prisma.expense.findFirst({
    where: { id: c.req.param("expenseId"), householdId: member.householdId },
    include: { splits: true, credits: { include: creditInclude } },
  });
  if (!expense) return c.json({ error: "Expense not found" }, 404);
  const { perMember, refundable } = refundableShares({ expense, otherCredits: expense.credits });
  return c.json({
    expenseId: expense.id,
    currency: expense.currency,
    refundable: refundable.toFixed(2),
    perMember: perMember.map((s) => ({ memberId: s.memberId, amount: s.amount.toFixed(2) })),
    credits: expense.credits,
  });
});

// POST /api/finance/credits/refund
app.post("/credits/refund", async (c) => {
  const userId = c.get("userId");
  const body = await readBody(c, schemas.refund);
  const member = await currentMember(userId);
  const householdId = member.householdId;

  const replay = await findReplay(householdId, body.clientRequestId);
  if (replay) return c.json({ success: true, credit: matchingRefund(replay, body), replayed: true });
  const receivedById = body.receivedById ?? userId;
  await requireReceiver(householdId, receivedById);
  const mode: RefundMode = body.mode ?? "proportional";

  try {
    const result = await prisma.$transaction(async (tx) => {
      const expense = await lockExpense(tx, body.expenseId, householdId);
      if (!expense) return null;
      // A copy of this request may have committed while we waited for the
      // lock. Check again before planning, or the copy's own refund would
      // count against it and fail the limit check.
      if (body.clientRequestId) {
        const first = await tx.expenseCredit.findUnique({
          where: { householdId_clientRequestId: { householdId, clientRequestId: body.clientRequestId } },
          include: creditInclude,
        });
        if (first) return { credit: matchingRefund(first, body), replayed: true };
      }
      const otherCredits = await tx.expenseCredit.findMany({ where: { expenseId: expense.id }, include: creditInclude });
      const splits = planRefund({ expense, otherCredits, amount: new Decimal(body.amount), mode, memberId: body.memberId, splits: body.splits });
      const credit = await tx.expenseCredit.create({
        data: {
          householdId,
          kind: "refund",
          expenseId: expense.id,
          ...textFields(body),
          title: body.encrypted ? body.title : body.title.trim(),
          amount: new Decimal(body.amount),
          currency: expense.currency,
          category: expense.category,
          receivedById,
          splitType: mode,
          date: body.date ? new Date(body.date) : new Date(),
          clientRequestId: body.clientRequestId ?? null,
          createdBy: userId,
          encrypted: !!body.encrypted,
          nonce: body.nonce || null,
          encryptionEpoch: body.encryptionEpoch ?? 1,
          splits: { create: splits.map((s) => ({ memberId: s.memberId, amount: s.amount })) },
        },
        include: creditInclude,
      });
      return { credit, replayed: false };
    });
    if (!result) return c.json({ error: "Expense not found" }, 404);
    if (result.replayed) return c.json({ success: true, credit: result.credit, replayed: true });
    return c.json({ success: true, credit: result.credit }, 201);
  } catch (err) {
    // Two retries raced: the unique request id let only one through.
    if (isUniqueViolation(err)) {
      const first = await findReplay(householdId, body.clientRequestId);
      if (first) return c.json({ success: true, credit: matchingRefund(first, body), replayed: true });
    }
    throw err;
  }
});

// POST /api/finance/credits/deposit
app.post("/credits/deposit", async (c) => {
  const userId = c.get("userId");
  const body = await readBody(c, schemas.deposit);
  const member = await currentMember(userId);
  const householdId = member.householdId;

  const replay = await findReplay(householdId, body.clientRequestId);
  if (replay) {
    if (replay.kind !== "deposit") badRequest("This request id was already used for something else");
    return c.json({ success: true, credit: replay, replayed: true });
  }
  const receivedById = body.receivedById ?? userId;
  await requireReceiver(householdId, receivedById);
  const members = await prisma.householdMember.findMany({ where: { householdId }, select: { id: true } });
  const plan = planDeposit(new Decimal(body.amount), members.map((m) => m.id), body.participantIds, body.splits);

  try {
    const credit = await prisma.expenseCredit.create({
      data: {
        householdId,
        kind: "deposit",
        ...textFields(body),
        title: body.encrypted ? body.title : body.title.trim(),
        amount: new Decimal(body.amount),
        currency: body.currency ?? "EUR",
        category: body.category?.trim() || null,
        receivedById,
        splitType: plan.splitType,
        date: body.date ? new Date(body.date) : new Date(),
        clientRequestId: body.clientRequestId ?? null,
        createdBy: userId,
        encrypted: !!body.encrypted,
        nonce: body.nonce || null,
        encryptionEpoch: body.encryptionEpoch ?? 1,
        splits: { create: plan.splits.map((s) => ({ memberId: s.memberId, amount: s.amount })) },
      },
      include: creditInclude,
    });
    return c.json({ success: true, credit }, 201);
  } catch (err) {
    if (isUniqueViolation(err)) {
      const first = await findReplay(householdId, body.clientRequestId);
      if (first) return c.json({ success: true, credit: first, replayed: true });
    }
    throw err;
  }
});

// PATCH /api/finance/credits/:id
app.patch("/credits/:id", async (c) => {
  const userId = c.get("userId");
  const body = await readBody(c, schemas.creditPatch);
  const member = await currentMember(userId);
  const householdId = member.householdId;
  const existing = await prisma.expenseCredit.findFirst({ where: { id: c.req.param("id"), householdId }, include: creditInclude });
  if (!existing) return c.json({ error: "Credit not found" }, 404);
  if (body.receivedById !== undefined) await requireReceiver(householdId, body.receivedById);

  const replan = body.amount !== undefined || body.mode !== undefined || body.memberId !== undefined || body.splits !== undefined || body.participantIds !== undefined;
  const amount = new Decimal(body.amount ?? existing.amount);

  const credit = await prisma.$transaction(async (tx) => {
    let splits: { memberId: string; amount: Decimal }[] | null = null;
    let splitType = existing.splitType;
    if (replan && existing.kind === "refund" && existing.expenseId) {
      const expense = await lockExpense(tx, existing.expenseId, householdId);
      if (!expense) badRequest("The purchase for this refund no longer exists");
      const otherCredits = await tx.expenseCredit.findMany({ where: { expenseId: existing.expenseId, id: { not: existing.id } }, include: creditInclude });
      const previousMode = (["proportional", "member", "custom"] as const).find((m) => m === existing.splitType) ?? "proportional";
      const mode: RefundMode = body.mode ?? previousMode;
      const memberId = body.memberId ?? (mode === "member" ? existing.splits[0]?.memberId : undefined);
      splits = planRefund({ expense: expense!, otherCredits, amount, mode, memberId, splits: body.splits });
      splitType = mode;
    } else if (replan) {
      const members = await tx.householdMember.findMany({ where: { householdId }, select: { id: true } });
      const participants = body.participantIds ?? (body.splits ? undefined : existing.splits.map((s) => s.memberId).filter((id) => members.some((m) => m.id === id)));
      const plan = planDeposit(amount, members.map((m) => m.id), participants, body.splits);
      splits = plan.splits;
      splitType = plan.splitType;
    }
    if (splits) {
      await tx.expenseCreditSplit.deleteMany({ where: { creditId: existing.id } });
      await tx.expenseCreditSplit.createMany({ data: splits.map((s) => ({ creditId: existing.id, memberId: s.memberId, amount: s.amount })) });
    }
    return tx.expenseCredit.update({
      where: { id: existing.id },
      data: {
        ...textFields(body),
        ...(body.encrypted !== undefined && { encrypted: body.encrypted }),
        ...(body.nonce !== undefined && { nonce: body.nonce || null }),
        ...(body.encryptionEpoch !== undefined && { encryptionEpoch: body.encryptionEpoch }),
        ...(body.date !== undefined && { date: new Date(body.date) }),
        ...(body.receivedById !== undefined && { receivedById: body.receivedById }),
        ...(existing.kind === "deposit" && body.category !== undefined && { category: body.category?.trim() || null }),
        ...(splits && { amount, splitType }),
      },
      include: creditInclude,
    });
  });
  return c.json({ success: true, credit });
});

// DELETE /api/finance/credits/:id
app.delete("/credits/:id", async (c) => {
  const member = await currentMember(c.get("userId"));
  const existing = await prisma.expenseCredit.findFirst({ where: { id: c.req.param("id"), householdId: member.householdId } });
  if (!existing) return c.json({ error: "Credit not found" }, 404);
  await prisma.expenseCredit.delete({ where: { id: existing.id } });
  return c.json({ success: true });
});

// ── Default split for new one-off expenses ──

app.get("/split-default", async (c) => {
  const member = await currentMember(c.get("userId"));
  const splitDefault = await prisma.expenseSplitDefault.findUnique({
    where: { householdId: member.householdId },
    include: { members: { select: { memberId: true, percentage: true, shares: true } } },
  });
  return c.json({ splitDefault });
});

app.put("/split-default", async (c) => {
  const userId = c.get("userId");
  const body = await readBody(c, schemas.splitDefault);
  const member = await currentMember(userId);
  const householdId = member.householdId;
  const memberIds = new Set((await prisma.householdMember.findMany({ where: { householdId }, select: { id: true } })).map((m) => m.id));
  const ids = body.members.map((m) => m.memberId);
  if (new Set(ids).size !== ids.length) badRequest("Each person can appear only once in a split");
  if (ids.some((id) => !memberIds.has(id))) badRequest("Every person in the split must belong to this household");

  const rows = body.splitType === "percentage"
    ? body.members.filter((m) => (m.percentage ?? 0) > 0)
    : body.splitType === "shares"
      ? body.members.filter((m) => (m.shares ?? 0) > 0)
      : body.members;
  if (!rows.length) badRequest("Choose at least one person");
  if (body.splitType === "percentage") {
    const sum = rows.reduce((v, m) => v.add(new Decimal(m.percentage!)), new Decimal(0));
    if (!sum.eq(100)) badRequest("Percentages must add up to 100");
  }

  const splitDefault = await prisma.$transaction(async (tx) => {
    const saved = await tx.expenseSplitDefault.upsert({
      where: { householdId },
      create: { householdId, splitType: body.splitType, updatedBy: userId },
      update: { splitType: body.splitType, updatedBy: userId },
    });
    await tx.expenseSplitDefaultMember.deleteMany({ where: { defaultId: saved.id } });
    await tx.expenseSplitDefaultMember.createMany({
      data: rows.map((m) => ({
        defaultId: saved.id,
        memberId: m.memberId,
        percentage: body.splitType === "percentage" ? new Decimal(m.percentage!) : null,
        shares: body.splitType === "shares" ? new Decimal(m.shares!) : null,
      })),
    });
    return tx.expenseSplitDefault.findUnique({
      where: { id: saved.id },
      include: { members: { select: { memberId: true, percentage: true, shares: true } } },
    });
  });
  return c.json({ success: true, splitDefault });
});

app.delete("/split-default", async (c) => {
  const member = await currentMember(c.get("userId"));
  await prisma.expenseSplitDefault.deleteMany({ where: { householdId: member.householdId } });
  return c.json({ success: true });
});

export default app;

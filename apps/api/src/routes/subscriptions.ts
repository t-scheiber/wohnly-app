import { savedSplitRows, recalculatedRows, writeSubscriptionSplits, type SavedSplitRow, type SavedSplitType } from "../lib/finance-splits.js";
import { readBody, schemas, requireHouseholdMembers, pagination, badRequest } from "../lib/request-validation.js";
import { Hono } from "hono";
import { requireAuth } from "../middleware/auth.js";
import { prisma } from "../lib/prisma.js";
import { Decimal } from "@prisma/client-runtime-utils";
import type { AppEnv } from "../types.js";

const app = new Hono<AppEnv>();
app.use("*", requireAuth);

// GET /api/subscriptions
app.get("/", async (c) => {
  const userId = c.get("userId") as string;

  const member = await prisma.householdMember.findFirst({ where: { userId } });
  if (!member) return c.json({ error: "No household" }, 400);

  const subscriptions = await prisma.subscription.findMany({
    where: { householdId: member.householdId },
    include: { splits: true },
    orderBy: [{ active: "desc" }, { billingDate: "asc" }],
  });

  return c.json({ subscriptions });
});

// POST /api/subscriptions
// Recurring bills keep their own people and weights. Without `splits` the
// bill is split equally between everyone in the household.
app.post("/", async (c) => {
  const userId = c.get("userId") as string;
  const body = await readBody(c, schemas.subscription);

  const { name, description, amount, currency, frequency, category, billingDate, splitType, splits, includeNewMembers, encrypted, nonce, encryptionEpoch } = body;

  if (!name?.trim()) return c.json({ error: "Name is required" }, 400);
  if (!amount || amount <= 0) return c.json({ error: "Amount must be positive" }, 400);
  if (!frequency) return c.json({ error: "Frequency is required" }, 400);
  if (!category?.trim()) return c.json({ error: "Category is required" }, 400);

  const member = await prisma.householdMember.findFirst({ where: { userId } });
  if (!member) return c.json({ error: "No household" }, 400);

  const members = await prisma.householdMember.findMany({
    where: { householdId: member.householdId },
    select: { id: true },
  });

  const type = splitType ?? "equal";
  const rows = savedSplitRows(new Decimal(amount), type, members.map(m => m.id), splits);

  const subscription = await prisma.subscription.create({
    data: {
      householdId: member.householdId,
      name: encrypted ? name : name.trim(),
      description: encrypted ? (description || null) : (description?.trim() || null),
      encrypted: !!encrypted,
      nonce: nonce || null,
      encryptionEpoch: encryptionEpoch ?? 1,
      amount: new Decimal(amount),
      currency: currency ?? "EUR",
      frequency,
      category: category.trim(),
      billingDate: billingDate ? new Date(billingDate) : null,
      createdBy: userId,
      splitType: type,
      // "Everyone, split equally" keeps meaning everyone when someone moves in.
      includeNewMembers: type === "equal" ? (includeNewMembers ?? !splits) : false,
      splits: {
        create: rows.map(r => ({ memberId: r.memberId, amount: r.amount, percentage: r.percentage, shares: r.shares })),
      },
    },
    include: { splits: true },
  });

  return c.json({ success: true, subscription }, 201);
});

// PATCH /api/subscriptions/:id
// A new total is split again with the bill's saved weights. Sending
// `splitType` or `splits` replaces the saved people and weights. Expenses
// already recorded are never changed by this.
app.patch("/:id", async (c) => {
  const userId = c.get("userId") as string;
  const subscriptionId = c.req.param("id");
  const body = await readBody(c, schemas.subscriptionPatch);

  const member = await prisma.householdMember.findFirst({ where: { userId } });
  if (!member) return c.json({ error: "No household" }, 400);

  const existing = await prisma.subscription.findFirst({
    where: { id: subscriptionId, householdId: member.householdId },
    include: { splits: true },
  });
  if (!existing) return c.json({ error: "Subscription not found" }, 404);

  const { name, description, amount, currency, frequency, category, billingDate, active, splitType, splits, includeNewMembers, encrypted, nonce, encryptionEpoch } = body;

  const total = new Decimal(amount ?? existing.amount);
  const nextType = splitType ?? existing.splitType;
  const existingRows: SavedSplitRow[] = existing.splits.map(s => ({
    memberId: s.memberId,
    amount: new Decimal(s.amount),
    percentage: s.percentage === null ? null : new Decimal(s.percentage),
    shares: s.shares === null ? null : new Decimal(s.shares),
  }));
  let rows: SavedSplitRow[] | null = null;
  if (splits !== undefined) {
    const members = await prisma.householdMember.findMany({ where: { householdId: member.householdId }, select: { id: true } });
    rows = savedSplitRows(total, nextType as SavedSplitType, members.map(m => m.id), splits);
  } else if (splitType !== undefined && splitType !== existing.splitType) {
    if (splitType !== "equal") badRequest("Enter each person's part when you change how this bill is split");
    const ids = existingRows.length ? existingRows.map(r => r.memberId) : (await prisma.householdMember.findMany({ where: { householdId: member.householdId }, select: { id: true } })).map(m => m.id);
    rows = savedSplitRows(total, "equal", ids, ids.map(memberId => ({ memberId })));
  } else if (amount !== undefined) {
    rows = recalculatedRows(total, nextType, existingRows);
  }

  const subscription = await prisma.$transaction(async tx => {
    if (rows) await writeSubscriptionSplits(tx, subscriptionId, rows);
    return tx.subscription.update({
    where: { id: subscriptionId },
    data: {
      ...(name !== undefined && { name: encrypted ? name : name.trim() }),
      ...(description !== undefined && { description: encrypted ? (description || null) : (description?.trim() || null) }),
      ...(encrypted !== undefined && { encrypted }),
      ...(nonce !== undefined && { nonce: nonce || null }),
      ...(encryptionEpoch !== undefined && { encryptionEpoch }),
      ...(amount !== undefined && { amount: new Decimal(amount) }),
      ...(currency !== undefined && { currency }),
      ...(frequency !== undefined && { frequency }),
      ...(category !== undefined && { category: category.trim() }),
      ...(billingDate !== undefined && { billingDate: billingDate ? new Date(billingDate) : null }),
      ...(active !== undefined && { active }),
      ...(splitType !== undefined && { splitType }),
      ...(nextType !== "equal"
        ? { includeNewMembers: false }
        : includeNewMembers !== undefined && { includeNewMembers }),
    },
    include: { splits: true },
  });

  });

  return c.json({ success: true, subscription });
});

// DELETE /api/subscriptions/:id
app.delete("/:id", async (c) => {
  const userId = c.get("userId") as string;
  const subscriptionId = c.req.param("id");

  const member = await prisma.householdMember.findFirst({ where: { userId } });
  if (!member) return c.json({ error: "No household" }, 400);

  const existing = await prisma.subscription.findFirst({
    where: { id: subscriptionId, householdId: member.householdId },
  });
  if (!existing) return c.json({ error: "Subscription not found" }, 404);

  await prisma.subscription.delete({ where: { id: subscriptionId } });
  return c.json({ success: true });
});

export default app;

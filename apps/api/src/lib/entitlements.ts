import { HTTPException } from "hono/http-exception";
import { refreshWindowsPurchases } from "./windows-purchases.js";
import { prisma } from "./prisma.js";

export async function getEntitlements(userId: string) {
  await refreshWindowsPurchases(userId);
  const [subscription, purchase, windows] = await Promise.all([
    prisma.userSubscription.findUnique({ where: { userId } }),
    prisma.revenueCatPurchase.findFirst({
      where: { userId, active: true },
      select: { transactionId: true },
    }),
    prisma.windowsPurchase.findFirst({
      // Confirmed revocations set validUntil to verifiedAt. An expired
      // positive grant still needs a successful recheck or restore.
      where: { userId, validUntil: { gt: prisma.windowsPurchase.fields.verifiedAt } },
      orderBy: { validUntil: "desc" },
      select: { validUntil: true },
    }),
  ]);

  if (purchase) return { pro: true, plan: "lifetime", provider: "revenuecat" };
  if (windows && windows.validUntil > new Date()) {
    return { pro: true, plan: "lifetime", provider: "microsoft" };
  }
  if (windows && subscription?.status !== "active") {
    throw new HTTPException(503, {
      res: Response.json({ error: "Purchase verification unavailable" }, {
        status: 503, headers: { "Cache-Control": "private, no-store" },
      }),
    });
  }
  return {
    pro: subscription?.status === "active",
    plan: subscription?.plan ?? "free",
    provider: subscription?.provider ?? null,
  };
}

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
      where: { userId, validUntil: { gt: new Date() } },
      select: { itemId: true },
    }),
  ]);

  if (purchase) return { pro: true, plan: "lifetime", provider: "revenuecat" };
  if (windows) return { pro: true, plan: "lifetime", provider: "microsoft" };
  return {
    pro: subscription?.status === "active",
    plan: subscription?.plan ?? "free",
    provider: subscription?.provider ?? null,
  };
}

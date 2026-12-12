import { prisma } from "./prisma.js";

export async function getEntitlements(userId: string) {
  const [subscription, purchase] = await Promise.all([
    prisma.userSubscription.findUnique({ where: { userId } }),
    prisma.revenueCatPurchase.findFirst({
      where: { userId, active: true },
      select: { transactionId: true },
    }),
  ]);

  if (purchase) return { pro: true, plan: "lifetime", provider: "revenuecat" };
  return {
    pro: subscription?.status === "active",
    plan: subscription?.plan ?? "free",
    provider: subscription?.provider ?? null,
  };
}

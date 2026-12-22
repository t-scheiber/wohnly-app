import type { Prisma } from "@prisma/client";

/**
 * Whether the user is a member of a household other than `householdId`. The
 * app works with one household per person: with two, every route would pick one
 * of them and new entries could land in the wrong home.
 */
export async function inAnotherHousehold(
  tx: Pick<Prisma.TransactionClient, "householdMember">,
  userId: string,
  householdId?: string,
): Promise<boolean> {
  const other = await tx.householdMember.findFirst({
    where: { userId, ...(householdId && { householdId: { not: householdId } }) },
    select: { id: true },
  });
  return !!other;
}

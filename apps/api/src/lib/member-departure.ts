import type { Prisma } from "@prisma/client";
import { removeUserFromFinanceSplits } from "./finance-splits.js";

export async function cleanMemberDeparture(tx: Prisma.TransactionClient, householdId: string, userId: string) {
  await tx.todo.deleteMany({ where: { householdId, isPersonal: true, creatorId: userId } });
  await tx.shoppingItem.deleteMany({ where: { householdId, isPersonal: true, addedBy: userId } });
  await tx.event.deleteMany({ where: { householdId, visibility: "personal", creatorId: userId } });
  // Recurring bills and the default split move the leaver's part to the people who stay.
  await removeUserFromFinanceSplits(tx, householdId, userId);
  const owner = await tx.householdMember.findFirst({ where: { householdId, userId: { not: userId }, role: "OWNER" } });
  if (!owner) {
    const successor = await tx.householdMember.findFirst({ where: { householdId, userId: { not: userId } }, orderBy: { joinedAt: "asc" } });
    if (successor) await tx.householdMember.update({ where: { id: successor.id }, data: { role: "OWNER" } });
  }
}

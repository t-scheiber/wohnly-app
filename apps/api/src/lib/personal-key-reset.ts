import type { Prisma } from "@prisma/client";

/**
 * Starts a new personal key when none of the person's usable devices has the
 * current one, for example after replacing a lost phone. Otherwise the new
 * device waits forever for a key nobody can send and can't save personal
 * items. Records under the old key stay readable on a device that still has it.
 */
export async function resetOrphanedPersonalKey(tx: Prisma.TransactionClient, userId: string): Promise<void> {
  const user = await tx.user.findUniqueOrThrow({
    where: { id: userId },
    select: { personalKeyEpoch: true, personalKeyInitializedAt: true },
  });
  if (!user.personalKeyInitializedAt) return;
  const holder = await tx.personalKeyEnvelope.findFirst({
    where: {
      userId,
      keyEpoch: user.personalKeyEpoch,
      device: { userId, status: "approved", householdRevocations: { none: {} } },
    },
    select: { id: true },
  });
  if (holder) return;
  await tx.user.updateMany({
    where: { id: userId, personalKeyEpoch: user.personalKeyEpoch },
    data: { personalKeyEpoch: { increment: 1 }, personalKeyInitializedAt: null },
  });
}

-- Chores: one-time turn swaps and the opt-in "last spare" restock prompt.
--
-- Additive only: new nullable or defaulted columns on Chore, ChoreCompletion
-- and ShoppingItem, plus two new tables. No existing column, row or encrypted
-- value changes. Existing chores get restockEnabled = false, so nothing about
-- them changes until someone turns the prompt on. No unique indexes, so
-- `prisma db push` applies this without --accept-data-loss.
--
-- Deploys run `prisma db push` from schema.prisma (see deploy-api.yml), which
-- makes these same changes. This file is the reviewed SQL for the chore part
-- of that step, generated offline with
--   prisma migrate diff --from-schema <schema before this work> --to-schema prisma/schema.prisma --script
-- and filtered to the chore and shopping statements. The finance changes are
-- in 20261212_finance_splits_refunds.sql. Keep it outside prisma/migrations
-- so `prisma migrate deploy` does not pick it up. It has not been run against
-- any database.

-- AlterTable
ALTER TABLE "ShoppingItem" ADD COLUMN     "sourceChoreId" TEXT;

-- AlterTable
ALTER TABLE "Chore" ADD COLUMN     "restockEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "restockEncrypted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "restockEncryptionEpoch" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "restockName" TEXT,
ADD COLUMN     "restockNonce" TEXT,
ADD COLUMN     "restockQuantity" TEXT;

-- AlterTable
ALTER TABLE "ChoreCompletion" ADD COLUMN     "restockRequested" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "ChoreRestockImage" (
    "choreId" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "nonce" TEXT NOT NULL,
    "encryptionEpoch" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChoreRestockImage_pkey" PRIMARY KEY ("choreId")
);

-- CreateTable
CREATE TABLE "ChoreSwap" (
    "id" TEXT NOT NULL,
    "householdId" TEXT NOT NULL,
    "choreId" TEXT NOT NULL,
    "occurrenceDate" TEXT NOT NULL,
    "fromMemberId" TEXT NOT NULL,
    "toMemberId" TEXT NOT NULL,
    "returnChoreId" TEXT,
    "returnDate" TEXT,
    "requestedById" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "respondedAt" TIMESTAMP(3),
    "fulfilledAt" TIMESTAMP(3),
    "returnFulfilledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChoreSwap_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ChoreSwap_householdId_status_idx" ON "ChoreSwap"("householdId", "status");

-- CreateIndex
CREATE INDEX "ChoreSwap_choreId_status_idx" ON "ChoreSwap"("choreId", "status");

-- CreateIndex
CREATE INDEX "ChoreSwap_returnChoreId_idx" ON "ChoreSwap"("returnChoreId");

-- CreateIndex
CREATE INDEX "ShoppingItem_sourceChoreId_checked_idx" ON "ShoppingItem"("sourceChoreId", "checked");

-- AddForeignKey
ALTER TABLE "ShoppingItem" ADD CONSTRAINT "ShoppingItem_sourceChoreId_fkey" FOREIGN KEY ("sourceChoreId") REFERENCES "Chore"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChoreRestockImage" ADD CONSTRAINT "ChoreRestockImage_choreId_fkey" FOREIGN KEY ("choreId") REFERENCES "Chore"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChoreSwap" ADD CONSTRAINT "ChoreSwap_choreId_fkey" FOREIGN KEY ("choreId") REFERENCES "Chore"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChoreSwap" ADD CONSTRAINT "ChoreSwap_returnChoreId_fkey" FOREIGN KEY ("returnChoreId") REFERENCES "Chore"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChoreSwap" ADD CONSTRAINT "ChoreSwap_fromMemberId_fkey" FOREIGN KEY ("fromMemberId") REFERENCES "HouseholdMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChoreSwap" ADD CONSTRAINT "ChoreSwap_toMemberId_fkey" FOREIGN KEY ("toMemberId") REFERENCES "HouseholdMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

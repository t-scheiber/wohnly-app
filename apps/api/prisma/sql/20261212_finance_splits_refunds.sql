-- Finance: unequal recurring bills, default split, refunds and bottle deposits.
--
-- Additive only: two new columns with safe defaults and four new tables. No
-- existing column, row or encrypted value changes. Existing recurring bills
-- keep their split and get includeNewMembers = false, so nothing about them
-- changes until someone edits them.
--
-- Deploys run `prisma db push` from schema.prisma (see deploy-api.yml), which
-- makes these same changes without asking for --accept-data-loss. This file is
-- the reviewed SQL for that step, generated with
--   prisma migrate diff --from-schema <schema at 8d95115> --to-schema <finance schema> --script
-- and checked against a throwaway database holding legacy rows. Keep it
-- outside prisma/migrations so `prisma migrate deploy` does not pick it up.

-- AlterTable
ALTER TABLE "Subscription" ADD COLUMN     "includeNewMembers" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "SubscriptionSplit" ADD COLUMN     "shares" DECIMAL(8,2);

-- CreateTable
CREATE TABLE "ExpenseCredit" (
    "id" TEXT NOT NULL,
    "householdId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "expenseId" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "amount" DECIMAL(10,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'EUR',
    "category" TEXT,
    "receivedById" TEXT NOT NULL,
    "splitType" TEXT NOT NULL DEFAULT 'proportional',
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "clientRequestId" TEXT,
    "createdBy" TEXT NOT NULL,
    "encrypted" BOOLEAN NOT NULL DEFAULT false,
    "nonce" TEXT,
    "encryptionEpoch" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExpenseCredit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseCreditSplit" (
    "id" TEXT NOT NULL,
    "creditId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,

    CONSTRAINT "ExpenseCreditSplit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseSplitDefault" (
    "id" TEXT NOT NULL,
    "householdId" TEXT NOT NULL,
    "splitType" TEXT NOT NULL,
    "updatedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExpenseSplitDefault_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseSplitDefaultMember" (
    "id" TEXT NOT NULL,
    "defaultId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "percentage" DECIMAL(5,2),
    "shares" DECIMAL(8,2),

    CONSTRAINT "ExpenseSplitDefaultMember_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ExpenseCredit_householdId_date_idx" ON "ExpenseCredit"("householdId", "date");

-- CreateIndex
CREATE INDEX "ExpenseCredit_expenseId_idx" ON "ExpenseCredit"("expenseId");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseCredit_householdId_clientRequestId_key" ON "ExpenseCredit"("householdId", "clientRequestId");

-- CreateIndex
CREATE INDEX "ExpenseCreditSplit_creditId_idx" ON "ExpenseCreditSplit"("creditId");

-- CreateIndex
CREATE INDEX "ExpenseCreditSplit_memberId_idx" ON "ExpenseCreditSplit"("memberId");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseCreditSplit_creditId_memberId_key" ON "ExpenseCreditSplit"("creditId", "memberId");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseSplitDefault_householdId_key" ON "ExpenseSplitDefault"("householdId");

-- CreateIndex
CREATE INDEX "ExpenseSplitDefaultMember_memberId_idx" ON "ExpenseSplitDefaultMember"("memberId");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseSplitDefaultMember_defaultId_memberId_key" ON "ExpenseSplitDefaultMember"("defaultId", "memberId");

-- AddForeignKey
ALTER TABLE "ExpenseCredit" ADD CONSTRAINT "ExpenseCredit_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseCredit" ADD CONSTRAINT "ExpenseCredit_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseCreditSplit" ADD CONSTRAINT "ExpenseCreditSplit_creditId_fkey" FOREIGN KEY ("creditId") REFERENCES "ExpenseCredit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseCreditSplit" ADD CONSTRAINT "ExpenseCreditSplit_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "HouseholdMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseSplitDefault" ADD CONSTRAINT "ExpenseSplitDefault_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseSplitDefaultMember" ADD CONSTRAINT "ExpenseSplitDefaultMember_defaultId_fkey" FOREIGN KEY ("defaultId") REFERENCES "ExpenseSplitDefault"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseSplitDefaultMember" ADD CONSTRAINT "ExpenseSplitDefaultMember_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "HouseholdMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

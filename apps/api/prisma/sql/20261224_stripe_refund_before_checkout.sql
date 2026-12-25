-- Prisma db push applies this change before the new API starts. Existing
-- payment owners stay intact. Only early full refunds can omit the owner.
ALTER TABLE "StripePurchase" ALTER COLUMN "userId" DROP NOT NULL;

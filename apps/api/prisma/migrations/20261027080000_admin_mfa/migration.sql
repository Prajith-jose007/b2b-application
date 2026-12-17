-- AlterTable
ALTER TABLE "User" ADD COLUMN     "mfaLastCounter" INTEGER NOT NULL DEFAULT -1,
ADD COLUMN     "mfaPending" TEXT,
ADD COLUMN     "mfaPendingExpires" TIMESTAMP(3),
ADD COLUMN     "mfaRecoveryHashes" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "mfaSecret" TEXT;

-- AlterTable
ALTER TABLE "Session" ADD COLUMN     "mfaVerified" BOOLEAN NOT NULL DEFAULT false;

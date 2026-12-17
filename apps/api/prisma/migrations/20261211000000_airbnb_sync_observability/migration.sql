-- Repair databases that still have the original claim_owner CHECK constraint.
-- iCal reservations are intentionally stored as external claims without a local Booking row.
ALTER TABLE "InventoryClaim" DROP CONSTRAINT IF EXISTS "claim_owner";
ALTER TABLE "InventoryClaim"
  ADD CONSTRAINT "claim_owner" CHECK (
    (kind = 'BLOCK' AND "bookingId" IS NULL)
    OR (kind = 'EXTERNAL_BOOKING' AND source = 'AIRBNB' AND "bookingId" IS NULL)
    OR (kind IN ('HOLD', 'BOOKING') AND "bookingId" IS NOT NULL)
  );

ALTER TABLE "Property"
  ADD COLUMN "airbnbCalendarLastAttemptAt" TIMESTAMP(3),
  ADD COLUMN "airbnbCalendarLastError" TEXT,
  ADD COLUMN "airbnbCalendarSyncLeaseUntil" TIMESTAMP(3),
  ADD COLUMN "airbnbCalendarSyncEnabled" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE "AirbnbCalendarSyncLog" (
  "id" UUID NOT NULL,
  "propertyId" UUID NOT NULL,
  "status" TEXT NOT NULL,
  "importedCount" INTEGER NOT NULL DEFAULT 0,
  "error" TEXT,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3),
  CONSTRAINT "AirbnbCalendarSyncLog_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AirbnbCalendarSyncLog_propertyId_fkey"
    FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "AirbnbCalendarSyncLog_propertyId_startedAt_idx"
  ON "AirbnbCalendarSyncLog"("propertyId", "startedAt");

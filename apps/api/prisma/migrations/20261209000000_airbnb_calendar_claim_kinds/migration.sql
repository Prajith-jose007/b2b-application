ALTER TABLE "InventoryClaim" DROP CONSTRAINT "claim_owner";

ALTER TABLE "InventoryClaim"
  ADD CONSTRAINT "claim_owner" CHECK (
    (kind = 'BLOCK' AND "bookingId" IS NULL)
    OR (kind = 'EXTERNAL_BOOKING' AND source = 'AIRBNB' AND "bookingId" IS NULL)
    OR (kind IN ('HOLD', 'BOOKING') AND "bookingId" IS NOT NULL)
  );

-- Keep Airbnb iCal/email reservations linked to cleaning and inspection work
-- without creating fake local Booking, User, or Payment records.
ALTER TABLE "HousekeepingTask" ADD COLUMN "externalEventUid" TEXT;
CREATE UNIQUE INDEX "HousekeepingTask_externalEventUid_key" ON "HousekeepingTask"("externalEventUid");

ALTER TABLE "PropertyInspection" ADD COLUMN "externalEventUid" TEXT;
CREATE UNIQUE INDEX "PropertyInspection_externalEventUid_kind_key"
  ON "PropertyInspection"("externalEventUid", "kind");

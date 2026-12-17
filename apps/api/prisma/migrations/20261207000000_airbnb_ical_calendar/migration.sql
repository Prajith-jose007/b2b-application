ALTER TABLE "Property"
  ADD COLUMN "airbnbCalendarUrlEncrypted" TEXT,
  ADD COLUMN "airbnbCalendarExportTokenHash" TEXT,
  ADD COLUMN "airbnbCalendarExportTokenEncrypted" TEXT,
  ADD COLUMN "airbnbCalendarLastSyncedAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "Property_airbnbCalendarExportTokenHash_key"
  ON "Property"("airbnbCalendarExportTokenHash");

ALTER TABLE "InventoryClaim"
  ADD COLUMN "source" TEXT NOT NULL DEFAULT 'INTERNAL',
  ADD COLUMN "externalEventUid" TEXT;

CREATE UNIQUE INDEX "InventoryClaim_externalEventUid_key"
  ON "InventoryClaim"("externalEventUid");

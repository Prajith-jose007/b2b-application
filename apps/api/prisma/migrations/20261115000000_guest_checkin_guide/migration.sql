ALTER TABLE "Property"
  ADD COLUMN "checkInVideoUrl" TEXT,
  ADD COLUMN "equipmentGuide" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "wifiNetwork" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "wifiPassword" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "guestRules" TEXT NOT NULL DEFAULT '';

ALTER TABLE "Booking"
  ADD COLUMN "guestGuideMessageSentAt" TIMESTAMP(3),
  ADD COLUMN "guestGuideEmailSentAt" TIMESTAMP(3);

ALTER TABLE "Property"
  ADD COLUMN "roomNumber" TEXT NOT NULL DEFAULT '';

ALTER TABLE "Booking"
  ADD COLUMN "dayBeforeCheckInMessageSentAt" TIMESTAMP(3),
  ADD COLUMN "dayBeforeCheckInEmailSentAt" TIMESTAMP(3);

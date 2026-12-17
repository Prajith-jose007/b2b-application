ALTER TABLE "Booking"
  ADD COLUMN "confirmedAt" TIMESTAMP(3),
  ADD COLUMN "bookingConfirmationEmailSentAt" TIMESTAMP(3),
  ADD COLUMN "bookingConfirmationWhatsAppSentAt" TIMESTAMP(3);

CREATE INDEX "Booking_state_confirmedAt_idx" ON "Booking"("state", "confirmedAt");

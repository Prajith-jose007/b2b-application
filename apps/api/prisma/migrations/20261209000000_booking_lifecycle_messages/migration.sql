ALTER TABLE "Booking"
  ADD COLUMN "bookingConfirmationMessageSentAt" TIMESTAMP(3),
  ADD COLUMN "dayBeforeCheckInWhatsAppSentAt" TIMESTAMP(3);

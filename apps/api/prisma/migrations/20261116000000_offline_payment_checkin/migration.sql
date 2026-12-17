ALTER TABLE "Booking"
  ADD COLUMN "paymentMethod" TEXT NOT NULL DEFAULT 'CARD',
  ADD COLUMN "offlinePaymentReceivedAt" TIMESTAMP(3),
  ADD COLUMN "checkedInAt" TIMESTAMP(3);

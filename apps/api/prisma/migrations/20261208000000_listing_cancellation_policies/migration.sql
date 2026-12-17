ALTER TABLE "Property"
  ADD COLUMN "shortTermCancellationPolicy" TEXT NOT NULL DEFAULT 'FLEXIBLE',
  ADD COLUMN "longTermCancellationPolicy" TEXT NOT NULL DEFAULT 'FIRM_LONG_TERM',
  ADD COLUMN "nonRefundableOptionEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "nonRefundableDiscountBps" INTEGER NOT NULL DEFAULT 1000;

ALTER TABLE "Quote"
  ADD COLUMN "shortTermCancellationPolicy" TEXT NOT NULL DEFAULT 'FLEXIBLE',
  ADD COLUMN "longTermCancellationPolicy" TEXT NOT NULL DEFAULT 'FIRM_LONG_TERM',
  ADD COLUMN "nonRefundable" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "nonRefundableDiscount" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "Booking"
  ADD COLUMN "cancellationRefundAmount" INTEGER;

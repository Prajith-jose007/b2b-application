ALTER TABLE "Quote" ALTER COLUMN "userId" DROP NOT NULL;
ALTER TABLE "Quote" ADD COLUMN "contactName" TEXT;
ALTER TABLE "Quote" ADD COLUMN "contactEmail" TEXT;
ALTER TABLE "Quote" ADD COLUMN "contactPhone" TEXT;
ALTER TABLE "Booking" ADD COLUMN "contactName" TEXT;
ALTER TABLE "Booking" ADD COLUMN "contactEmail" TEXT;
ALTER TABLE "Booking" ADD COLUMN "contactPhone" TEXT;

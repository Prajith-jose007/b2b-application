ALTER TABLE "Review"
  DROP CONSTRAINT "Review_bookingId_fkey",
  DROP CONSTRAINT "Review_authorId_fkey";

ALTER TABLE "Review"
  ALTER COLUMN "bookingId" DROP NOT NULL,
  ALTER COLUMN "authorId" DROP NOT NULL,
  ADD COLUMN "authorName" TEXT,
  ADD COLUMN "source" TEXT NOT NULL DEFAULT 'BOOKING';

ALTER TABLE "Review"
  ADD CONSTRAINT "Review_bookingId_fkey"
    FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "Review_authorId_fkey"
    FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "Review_propertyId_createdAt_idx" ON "Review"("propertyId", "createdAt");

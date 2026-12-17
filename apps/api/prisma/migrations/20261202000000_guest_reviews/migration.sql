CREATE TABLE "GuestReview" (
  "id" UUID NOT NULL,
  "bookingId" UUID NOT NULL,
  "reviewerId" UUID NOT NULL,
  "guestId" UUID NOT NULL,
  "rating" INTEGER NOT NULL,
  "body" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GuestReview_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "GuestReview_bookingId_key" ON "GuestReview"("bookingId");
CREATE INDEX "GuestReview_guestId_createdAt_idx" ON "GuestReview"("guestId", "createdAt");

ALTER TABLE "GuestReview" ADD CONSTRAINT "GuestReview_bookingId_fkey"
  FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GuestReview" ADD CONSTRAINT "GuestReview_reviewerId_fkey"
  FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "GuestReview" ADD CONSTRAINT "GuestReview_guestId_fkey"
  FOREIGN KEY ("guestId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

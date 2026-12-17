-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "payoutPauseReason" TEXT,
ADD COLUMN     "payoutPaused" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "Itinerary" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "country" TEXT NOT NULL DEFAULT 'United Arab Emirates',
    "coverImage" TEXT,
    "visibility" TEXT NOT NULL DEFAULT 'PUBLIC',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "bookingId" UUID,
    "createdById" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Itinerary_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ItineraryDay" (
    "id" UUID NOT NULL,
    "itineraryId" UUID NOT NULL,
    "dayNumber" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "ItineraryDay_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ItineraryActivity" (
    "id" UUID NOT NULL,
    "dayId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "time" TEXT NOT NULL DEFAULT '',
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "location" TEXT NOT NULL DEFAULT '',
    "durationMinutes" INTEGER,

    CONSTRAINT "ItineraryActivity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Itinerary_visibility_status_destination_idx" ON "Itinerary"("visibility", "status", "destination");

-- CreateIndex
CREATE INDEX "Itinerary_bookingId_status_idx" ON "Itinerary"("bookingId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ItineraryDay_itineraryId_dayNumber_key" ON "ItineraryDay"("itineraryId", "dayNumber");

-- CreateIndex
CREATE UNIQUE INDEX "ItineraryActivity_dayId_position_key" ON "ItineraryActivity"("dayId", "position");

-- AddForeignKey
ALTER TABLE "Itinerary" ADD CONSTRAINT "Itinerary_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Itinerary" ADD CONSTRAINT "Itinerary_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItineraryDay" ADD CONSTRAINT "ItineraryDay_itineraryId_fkey" FOREIGN KEY ("itineraryId") REFERENCES "Itinerary"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItineraryActivity" ADD CONSTRAINT "ItineraryActivity_dayId_fkey" FOREIGN KEY ("dayId") REFERENCES "ItineraryDay"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Itinerary" ADD CONSTRAINT "itinerary_visibility" CHECK ((visibility='PUBLIC' AND "bookingId" IS NULL) OR (visibility='BOOKING' AND "bookingId" IS NOT NULL));
ALTER TABLE "Itinerary" ADD CONSTRAINT "itinerary_status" CHECK (status IN ('DRAFT','PUBLISHED','ARCHIVED'));
ALTER TABLE "ItineraryDay" ADD CONSTRAINT "itinerary_day_number" CHECK ("dayNumber">0);
ALTER TABLE "ItineraryActivity" ADD CONSTRAINT "itinerary_activity_position" CHECK (position>=0);

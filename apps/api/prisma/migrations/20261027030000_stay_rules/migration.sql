-- AlterTable
ALTER TABLE "Property" ADD COLUMN     "maxNights" INTEGER NOT NULL DEFAULT 90,
ADD COLUMN     "minNights" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "Quote" ADD COLUMN     "bookingMode" TEXT NOT NULL DEFAULT 'INSTANT';

-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "bookingMode" TEXT NOT NULL DEFAULT 'INSTANT';

ALTER TABLE "Property" ADD CONSTRAINT "valid_stay_rules" CHECK ("minNights" > 0 AND "maxNights" >= "minNights" AND "maxNights" <= 90);
-- Native deployments enable PostGIS; portable local PostgreSQL does not bundle it.
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name='postgis') THEN
  CREATE EXTENSION IF NOT EXISTS postgis;
  EXECUTE 'CREATE INDEX property_geography ON "Property" USING gist ((ST_SetSRID(ST_MakePoint(longitude, latitude),4326)::geography))';
 END IF;
END $$;

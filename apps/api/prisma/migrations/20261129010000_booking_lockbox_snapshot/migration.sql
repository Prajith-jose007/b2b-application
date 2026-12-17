ALTER TABLE "Booking"
ADD COLUMN "lockboxCode" TEXT NOT NULL DEFAULT '0000';

UPDATE "Booking" AS booking
SET "lockboxCode" = property."lockboxCode"
FROM "Property" AS property
WHERE booking."propertyId" = property.id;

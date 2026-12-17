ALTER TABLE "Property"
ADD COLUMN "lockboxCode" TEXT NOT NULL DEFAULT '0000';

UPDATE "Property"
SET "lockboxCode" = floor(random() * 9000 + 1000)::int::text;

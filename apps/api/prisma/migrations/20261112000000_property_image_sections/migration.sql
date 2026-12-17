ALTER TABLE "Property"
ADD COLUMN "imageSections" JSONB NOT NULL DEFAULT '{}'::jsonb;

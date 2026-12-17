ALTER TABLE "InspectionAttachment" ALTER COLUMN "inspectionId" DROP NOT NULL;
ALTER TABLE "InspectionAttachment" ADD COLUMN IF NOT EXISTS "taskId" UUID;

CREATE INDEX IF NOT EXISTS "InspectionAttachment_taskId_idx" ON "InspectionAttachment"("taskId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'InspectionAttachment_taskId_fkey'
  ) THEN
    ALTER TABLE "InspectionAttachment"
      ADD CONSTRAINT "InspectionAttachment_taskId_fkey"
      FOREIGN KEY ("taskId") REFERENCES "HousekeepingTask"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

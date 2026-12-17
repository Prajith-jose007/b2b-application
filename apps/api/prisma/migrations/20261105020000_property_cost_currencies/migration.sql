ALTER TABLE "PropertyInventory" ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'USD';
ALTER TABLE "InspectionItem" ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'USD';
ALTER TABLE "DamageReport" ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'USD';
ALTER TABLE "MaintenanceRequest" ADD COLUMN "estimatedCost" INTEGER;
ALTER TABLE "MaintenanceRequest" ADD COLUMN "actualCost" INTEGER;
ALTER TABLE "MaintenanceRequest" ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'USD';

UPDATE "PropertyInventory" AS i SET "currency" = p."currency" FROM "Property" AS p WHERE i."propertyId" = p."id";
UPDATE "InspectionItem" AS i SET "currency" = p."currency" FROM "PropertyInspection" AS inspection JOIN "Property" AS p ON p."id" = inspection."propertyId" WHERE i."inspectionId" = inspection."id";
UPDATE "DamageReport" AS d SET "currency" = p."currency" FROM "Property" AS p WHERE d."propertyId" = p."id";
UPDATE "MaintenanceRequest" AS m SET "currency" = p."currency" FROM "Property" AS p WHERE m."propertyId" = p."id";

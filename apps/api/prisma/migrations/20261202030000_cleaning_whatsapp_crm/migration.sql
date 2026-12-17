ALTER TABLE "User" ADD COLUMN "whatsappNumber" TEXT;
CREATE UNIQUE INDEX "User_whatsappNumber_key" ON "User"("whatsappNumber");

CREATE TABLE "CleaningMessage" (
  "id" UUID NOT NULL,
  "taskId" UUID,
  "staffId" UUID,
  "senderId" UUID,
  "direction" TEXT NOT NULL,
  "senderPhone" TEXT NOT NULL,
  "body" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'RECEIVED',
  "providerMessageSid" TEXT,
  "providerError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CleaningMessage_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CleaningMessage_providerMessageSid_key" ON "CleaningMessage"("providerMessageSid");
CREATE INDEX "CleaningMessage_taskId_createdAt_idx" ON "CleaningMessage"("taskId", "createdAt");
CREATE INDEX "CleaningMessage_staffId_createdAt_idx" ON "CleaningMessage"("staffId", "createdAt");
ALTER TABLE "CleaningMessage" ADD CONSTRAINT "CleaningMessage_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "HousekeepingTask"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CleaningMessage" ADD CONSTRAINT "CleaningMessage_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CleaningMessage" ADD CONSTRAINT "CleaningMessage_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "CleaningMessageAttachment" (
  "id" UUID NOT NULL,
  "messageId" UUID NOT NULL,
  "storageKey" TEXT NOT NULL,
  "originalName" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "checksum" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CleaningMessageAttachment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CleaningMessageAttachment_messageId_idx" ON "CleaningMessageAttachment"("messageId");
ALTER TABLE "CleaningMessageAttachment" ADD CONSTRAINT "CleaningMessageAttachment_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "CleaningMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

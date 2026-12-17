CREATE TABLE "BookingEmailAccount" (
  "id" UUID NOT NULL,
  "email" TEXT NOT NULL,
  "refreshTokenEncrypted" TEXT NOT NULL,
  "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastSyncAt" TIMESTAMP(3),
  "lastError" TEXT,
  CONSTRAINT "BookingEmailAccount_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "BookingEmailAccount_email_key" ON "BookingEmailAccount"("email");

CREATE TABLE "ReservationEmailImport" (
  "id" UUID NOT NULL,
  "accountId" UUID NOT NULL,
  "gmailMessageId" TEXT NOT NULL,
  "threadId" TEXT,
  "subject" TEXT NOT NULL,
  "receivedAt" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'NEEDS_REVIEW',
  "eventType" TEXT NOT NULL DEFAULT 'RESERVATION',
  "originVerified" BOOLEAN NOT NULL DEFAULT false,
  "reservationReference" TEXT,
  "propertyName" TEXT,
  "propertyId" UUID,
  "guestName" TEXT,
  "checkIn" TIMESTAMP(3),
  "checkOut" TIMESTAMP(3),
  "guestCount" INTEGER,
  "amount" DOUBLE PRECISION,
  "currency" TEXT,
  "error" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ReservationEmailImport_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ReservationEmailImport_accountId_fkey"
    FOREIGN KEY ("accountId") REFERENCES "BookingEmailAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ReservationEmailImport_propertyId_fkey"
    FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ReservationEmailImport_gmailMessageId_key" ON "ReservationEmailImport"("gmailMessageId");
CREATE INDEX "ReservationEmailImport_status_receivedAt_idx" ON "ReservationEmailImport"("status", "receivedAt");
CREATE INDEX "ReservationEmailImport_reservationReference_idx" ON "ReservationEmailImport"("reservationReference");
CREATE INDEX "ReservationEmailImport_propertyId_receivedAt_idx" ON "ReservationEmailImport"("propertyId", "receivedAt");

CREATE TABLE "ReservationCommunication" (
"id" TEXT NOT NULL PRIMARY KEY,
"tenantId" TEXT NOT NULL,
"storeId" TEXT NOT NULL,
"reservationId" TEXT NOT NULL,
"event" TEXT NOT NULL,
"channel" TEXT NOT NULL DEFAULT 'EMAIL',
"status" TEXT NOT NULL,
"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
"updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "ReservationCommunication_tenantId_storeId_createdAt_idx" ON "ReservationCommunication"("tenantId","storeId","createdAt");
CREATE INDEX "ReservationCommunication_reservationId_createdAt_idx" ON "ReservationCommunication"("reservationId","createdAt");

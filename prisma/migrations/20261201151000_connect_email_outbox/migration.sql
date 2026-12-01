CREATE TABLE "ReservationEmailJob" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "version" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReservationEmailJob_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ReservationEmailJob_scope_event_version_key"
    ON "ReservationEmailJob"("tenantId", "storeId", "reservationId", "event", "version");
CREATE INDEX "ReservationEmailJob_status_nextAttemptAt_idx"
    ON "ReservationEmailJob"("status", "nextAttemptAt");
CREATE INDEX "ReservationEmailJob_reservationId_event_idx"
    ON "ReservationEmailJob"("reservationId", "event");

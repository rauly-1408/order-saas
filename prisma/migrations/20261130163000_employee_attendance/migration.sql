CREATE TABLE "AttendanceEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "storeId" TEXT,
    "action" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "recordedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AttendanceEvent_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "AttendanceState" (
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OFF_SHIFT',
    "version" INTEGER NOT NULL DEFAULT 0,
    "since" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AttendanceState_pkey" PRIMARY KEY ("tenantId","userId")
);
CREATE INDEX "AttendanceEvent_tenantId_userId_occurredAt_idx" ON "AttendanceEvent"("tenantId", "userId", "occurredAt");
CREATE INDEX "AttendanceEvent_tenantId_occurredAt_idx" ON "AttendanceEvent"("tenantId", "occurredAt");

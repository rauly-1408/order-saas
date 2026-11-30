CREATE TABLE "AttendanceCorrection" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "shiftId" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "previous" JSONB NOT NULL,
  "corrected" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "AttendanceCorrection_tenantId_userId_shiftId_createdAt_idx"
ON "AttendanceCorrection" ("tenantId", "userId", "shiftId", "createdAt");

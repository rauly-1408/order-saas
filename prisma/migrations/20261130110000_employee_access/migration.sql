ALTER TABLE "User"
  ALTER COLUMN "email" DROP NOT NULL,
  ADD COLUMN "employeePermissions" JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN "cashPinAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "cashPinRetryAt" TIMESTAMP(3);

CREATE TABLE "EmployeeOperation" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "storeId" TEXT,
  "employeeId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "targetId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "EmployeeOperation_tenantId_createdAt_idx" ON "EmployeeOperation"("tenantId", "createdAt");
CREATE INDEX "EmployeeOperation_tenantId_storeId_createdAt_idx" ON "EmployeeOperation"("tenantId", "storeId", "createdAt");

ALTER TABLE "CashSession" ADD COLUMN "reopenedFromId" TEXT;

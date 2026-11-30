CREATE TABLE "TableTransfer" (
 "id" TEXT NOT NULL,
 "tenantId" TEXT NOT NULL,
 "storeId" TEXT NOT NULL,
 "fromOrderId" TEXT NOT NULL,
 "toOrderId" TEXT NOT NULL,
 "employeeId" TEXT NOT NULL,
 "requestId" TEXT NOT NULL,
 "lines" JSONB NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "TableTransfer_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "TableTransfer_tenantId_requestId_key" ON "TableTransfer"("tenantId", "requestId");
CREATE INDEX "TableTransfer_tenantId_storeId_createdAt_idx" ON "TableTransfer"("tenantId", "storeId", "createdAt");
CREATE INDEX "TableTransfer_tenantId_fromOrderId_idx" ON "TableTransfer"("tenantId", "fromOrderId");
CREATE INDEX "TableTransfer_tenantId_toOrderId_idx" ON "TableTransfer"("tenantId", "toOrderId");

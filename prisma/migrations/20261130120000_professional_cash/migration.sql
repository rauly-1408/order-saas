CREATE TABLE "CashRegister" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "CashRegister_storeId_name_key" ON "CashRegister"("storeId", "name");
CREATE INDEX "CashRegister_tenantId_storeId_idx" ON "CashRegister"("tenantId", "storeId");
ALTER TABLE "CashSession" ADD COLUMN "registerId" TEXT REFERENCES "CashRegister"("id") ON DELETE RESTRICT,
  ADD COLUMN "openingDenominations" JSONB, ADD COLUMN "blindCount" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "CashShift" ADD COLUMN "countedDenominations" JSONB;
ALTER TABLE "CashMovement" ADD COLUMN "userId" TEXT, ADD COLUMN "requestId" TEXT;
CREATE UNIQUE INDEX "CashMovement_sessionId_requestId_key" ON "CashMovement"("sessionId", "requestId");
CREATE INDEX "CashSession_tenantId_storeId_registerId_closedAt_idx" ON "CashSession"("tenantId", "storeId", "registerId", "closedAt");
-- La caja principal histórica usa NULL. Su exclusividad la garantiza el bloqueo por local.
CREATE UNIQUE INDEX "CashSession_one_open_per_register" ON "CashSession"("registerId") WHERE "closedAt" IS NULL AND "registerId" IS NOT NULL;
ALTER TABLE "Order" ADD COLUMN "cashSessionId" TEXT, ADD COLUMN "cashRequestId" TEXT;
CREATE INDEX "Order_cashSessionId_paidAt_idx" ON "Order"("cashSessionId", "paidAt");
CREATE UNIQUE INDEX "Order_tenantId_cashRequestId_key" ON "Order"("tenantId", "cashRequestId");
CREATE TABLE "CashRefund" (
  "id" TEXT PRIMARY KEY,
  "tenantId" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL REFERENCES "CashSession"("id") ON DELETE RESTRICT,
  "orderId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "cashCents" INTEGER NOT NULL CHECK ("cashCents" >= 0),
  "otherCents" INTEGER NOT NULL CHECK ("otherCents" >= 0),
  "method" "PaymentMethod" NOT NULL,
  "reason" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ("cashCents" + "otherCents" > 0)
);
CREATE UNIQUE INDEX "CashRefund_tenantId_requestId_key" ON "CashRefund"("tenantId", "requestId");
CREATE INDEX "CashRefund_sessionId_createdAt_idx" ON "CashRefund"("sessionId", "createdAt");
CREATE INDEX "CashRefund_orderId_idx" ON "CashRefund"("orderId");

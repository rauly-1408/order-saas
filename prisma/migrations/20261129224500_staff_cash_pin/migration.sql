ALTER TABLE "User" ADD COLUMN "cashPinHash" TEXT,
                   ADD COLUMN "cashPinChangedAt" TIMESTAMP(3);

CREATE TABLE "CashTerminal" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "managerId" TEXT NOT NULL,
    "currentUserId" TEXT,
    "sessionNonce" TEXT,
    "idleUntil" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "attemptResetAt" TIMESTAMP(3),
    CONSTRAINT "CashTerminal_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CashTerminal_tokenHash_key" ON "CashTerminal"("tokenHash");
CREATE INDEX "CashTerminal_tenantId_expiresAt_idx" ON "CashTerminal"("tenantId", "expiresAt");

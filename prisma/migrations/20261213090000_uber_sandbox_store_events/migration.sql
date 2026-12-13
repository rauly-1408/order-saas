CREATE TABLE "UberSandboxStoreEvent" (
  "eventId" TEXT PRIMARY KEY,
  "eventType" TEXT NOT NULL,
  "uberStoreId" TEXT NOT NULL,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processedAt" TIMESTAMP(3),
  "responseStatus" INTEGER
);

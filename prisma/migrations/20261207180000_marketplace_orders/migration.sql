ALTER TYPE "OrderSource" ADD VALUE 'GLOVO';
ALTER TYPE "OrderSource" ADD VALUE 'UBER_EATS';
ALTER TYPE "OrderSource" ADD VALUE 'JUST_EAT';

ALTER TABLE "Order" ADD COLUMN "marketplaceOrderId" TEXT;
CREATE UNIQUE INDEX "Order_storeId_source_marketplaceOrderId_key"
ON "Order" ("storeId", "source", "marketplaceOrderId");

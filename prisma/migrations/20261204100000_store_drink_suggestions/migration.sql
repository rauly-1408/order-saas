ALTER TABLE "Store" ADD COLUMN "drinkSuggestion" JSONB;

CREATE TABLE "DrinkSuggestion" (
  "id" TEXT NOT NULL,
  "storeId" TEXT NOT NULL,
  "channel" "Channel" NOT NULL,
  "productId" TEXT NOT NULL,
  "shownAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "addedAt" TIMESTAMP(3),
  "attributedCents" INTEGER,
  "orderId" TEXT,
  CONSTRAINT "DrinkSuggestion_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DrinkSuggestion_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "Store"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "DrinkSuggestion_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "DrinkSuggestion_orderId_key" ON "DrinkSuggestion"("orderId");
CREATE INDEX "DrinkSuggestion_storeId_shownAt_idx" ON "DrinkSuggestion"("storeId", "shownAt");

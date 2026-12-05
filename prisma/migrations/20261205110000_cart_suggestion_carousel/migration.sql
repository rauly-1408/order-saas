DROP INDEX IF EXISTS "DrinkSuggestion_orderId_key";
CREATE INDEX IF NOT EXISTS "DrinkSuggestion_orderId_idx" ON "DrinkSuggestion"("orderId");
ALTER TABLE "DrinkSuggestion" ADD COLUMN IF NOT EXISTS "cartId" TEXT;

-- Mantener la unicidad histórica y permitir una rectificativa por devolución.
ALTER TABLE "Invoice" ADD COLUMN "cashRefundId" TEXT REFERENCES "CashRefund"("id") ON DELETE RESTRICT;
CREATE UNIQUE INDEX "Invoice_cashRefundId_key" ON "Invoice"("cashRefundId");
CREATE UNIQUE INDEX "Invoice_orderId_invoiceType_without_cash_refund_key"
  ON "Invoice"("orderId", "invoiceType") WHERE "cashRefundId" IS NULL;
DROP INDEX "Invoice_orderId_invoiceType_key";
CREATE INDEX "Invoice_orderId_invoiceType_idx" ON "Invoice"("orderId", "invoiceType");

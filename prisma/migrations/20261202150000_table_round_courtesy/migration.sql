ALTER TABLE "OrderLine" ADD COLUMN "courtesy" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "EmployeeOperation" ADD COLUMN "details" JSONB;

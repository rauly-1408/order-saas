ALTER TABLE "User"
  ADD COLUMN "employeePhone" TEXT,
  ADD COLUMN "employeeInviteHash" TEXT,
  ADD COLUMN "employeeInviteExpiresAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "User_employeeInviteHash_key" ON "User"("employeeInviteHash");

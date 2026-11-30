ALTER TABLE "ReservationCommunication"
  ADD COLUMN "dispatchKey" TEXT,
  ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX "ReservationCommunication_dispatchKey_key"
  ON "ReservationCommunication"("dispatchKey");

ALTER TABLE "source_snapshots" ADD COLUMN "attempt" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "requestedAt" TIMESTAMP(3),
  ADD COLUMN "errorCode" TEXT;
UPDATE "source_snapshots" SET "requestedAt" = "createdAt";
ALTER TABLE "source_snapshots" ALTER COLUMN "requestedAt" SET NOT NULL,
  ALTER COLUMN "requestedAt" SET DEFAULT CURRENT_TIMESTAMP;

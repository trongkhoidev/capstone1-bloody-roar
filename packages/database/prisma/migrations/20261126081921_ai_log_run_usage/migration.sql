-- AlterTable
ALTER TABLE "ai_logs" ADD COLUMN     "cacheHitTokens" INTEGER,
ADD COLUMN     "runId" TEXT;

-- CreateIndex
CREATE INDEX "ai_logs_runId_idx" ON "ai_logs"("runId");

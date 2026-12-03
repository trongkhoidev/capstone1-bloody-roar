-- CreateEnum
CREATE TYPE "TestGenStatus" AS ENUM ('QUEUED', 'RUNNING', 'NEEDS_INFO', 'DONE', 'FAILED', 'CANCELLED');

-- AlterTable
ALTER TABLE "test_cases" ADD COLUMN     "criterionRef" TEXT,
ADD COLUMN     "generationRunId" TEXT,
ADD COLUMN     "validation" JSONB;

-- CreateTable
CREATE TABLE "test_gen_runs" (
    "id" TEXT NOT NULL,
    "issueId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "status" "TestGenStatus" NOT NULL DEFAULT 'QUEUED',
    "stage" TEXT,
    "repairAttempt" INTEGER,
    "briefHash" TEXT NOT NULL,
    "sourceSha256" TEXT NOT NULL,
    "contextSha256" TEXT,
    "examples" JSONB,
    "candidates" JSONB,
    "needsInfo" JSONB,
    "error" TEXT,
    "calls" INTEGER NOT NULL DEFAULT 0,
    "sandboxRuns" INTEGER NOT NULL DEFAULT 0,
    "promptTokens" INTEGER NOT NULL DEFAULT 0,
    "cacheHitTokens" INTEGER NOT NULL DEFAULT 0,
    "completionTokens" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "test_gen_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "test_gen_runs_issueId_createdAt_idx" ON "test_gen_runs"("issueId", "createdAt");

-- CreateIndex
CREATE INDEX "test_gen_runs_status_createdAt_idx" ON "test_gen_runs"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "test_gen_runs" ADD CONSTRAINT "test_gen_runs_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "issues"("id") ON DELETE CASCADE ON UPDATE CASCADE;

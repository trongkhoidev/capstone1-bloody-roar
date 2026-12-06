-- CreateTable
CREATE TABLE "bug_probes" (
    "id" TEXT NOT NULL,
    "issueId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "snapshotId" TEXT NOT NULL,
    "sourceAttempt" INTEGER NOT NULL,
    "sourceSha256" TEXT NOT NULL,
    "framework" "TestFramework" NOT NULL,
    "version" TEXT NOT NULL,
    "call" JSONB NOT NULL,
    "callHash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "actual" TEXT,
    "error" TEXT,
    "sandboxRuns" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bug_probes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "bug_probes_issueId_callHash_createdAt_idx" ON "bug_probes"("issueId", "callHash", "createdAt");

-- CreateIndex
CREATE INDEX "bug_probes_status_createdAt_idx" ON "bug_probes"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "bug_probes" ADD CONSTRAINT "bug_probes_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "issues"("id") ON DELETE CASCADE ON UPDATE CASCADE;


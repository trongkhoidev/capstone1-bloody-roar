-- DropIndex
DROP INDEX "applications_developerId_idx";

-- DropIndex
DROP INDEX "issues_clientId_idx";

-- DropIndex
DROP INDEX "issues_developerId_idx";

-- DropIndex
DROP INDEX "reviews_developerId_idx";

-- CreateIndex
CREATE INDEX "applications_developerId_createdAt_idx" ON "applications"("developerId", "createdAt");

-- CreateIndex
CREATE INDEX "issues_clientId_createdAt_idx" ON "issues"("clientId", "createdAt");

-- CreateIndex
CREATE INDEX "issues_developerId_completedAt_idx" ON "issues"("developerId", "completedAt");

-- CreateIndex
CREATE INDEX "reviews_developerId_createdAt_idx" ON "reviews"("developerId", "createdAt");


-- Backfill completion time for bounties finished before completedAt was written
UPDATE "issues" SET "completedAt" = "updatedAt" WHERE "status" = 'COMPLETED' AND "completedAt" IS NULL;

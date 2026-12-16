-- CreateTable
CREATE TABLE "test_plans" (
    "id" TEXT NOT NULL,
    "issueId" TEXT NOT NULL,
    "briefHash" TEXT NOT NULL,
    "sourceSha256" TEXT NOT NULL,
    "plan" JSONB NOT NULL,
    "confirmations" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "test_plans_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "test_plans_issueId_key" ON "test_plans"("issueId");

-- AddForeignKey
ALTER TABLE "test_plans" ADD CONSTRAINT "test_plans_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "issues"("id") ON DELETE CASCADE ON UPDATE CASCADE;

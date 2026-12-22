-- CreateTable
CREATE TABLE "criteria_feedback" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "testCaseId" TEXT NOT NULL,
    "category" "IssueCategory" NOT NULL,
    "technique" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "promptVersion" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "criteria_feedback_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "criteria_feedback_testCaseId_key" ON "criteria_feedback"("testCaseId");

-- CreateIndex
CREATE INDEX "criteria_feedback_category_clientId_idx" ON "criteria_feedback"("category", "clientId");

-- AddForeignKey
ALTER TABLE "criteria_feedback" ADD CONSTRAINT "criteria_feedback_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


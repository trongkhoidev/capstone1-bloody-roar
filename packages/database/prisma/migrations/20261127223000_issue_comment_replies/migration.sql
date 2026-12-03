ALTER TABLE "issue_comments" ADD COLUMN "parentId" TEXT;

CREATE INDEX "issue_comments_parentId_idx" ON "issue_comments"("parentId");

ALTER TABLE "issue_comments" ADD CONSTRAINT "issue_comments_parentId_fkey"
  FOREIGN KEY ("parentId") REFERENCES "issue_comments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

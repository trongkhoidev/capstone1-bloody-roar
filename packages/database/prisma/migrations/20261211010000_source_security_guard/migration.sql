ALTER TABLE "source_snapshots"
  ADD COLUMN "securityStatus" TEXT NOT NULL DEFAULT 'PENDING',
  ADD COLUMN "securityReport" JSONB,
  ADD COLUMN "contentHash" TEXT,
  ADD COLUMN "acknowledgement" TEXT,
  ADD COLUMN "acknowledgedBy" TEXT,
  ADD COLUMN "acknowledgedAt" TIMESTAMP(3);
CREATE TABLE "_SourceInputs" (
  "A" TEXT NOT NULL REFERENCES "attachments"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "B" TEXT NOT NULL REFERENCES "source_snapshots"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "_SourceInputs_AB_unique" ON "_SourceInputs"("A", "B");
CREATE INDEX "_SourceInputs_B_index" ON "_SourceInputs"("B");
INSERT INTO "_SourceInputs" ("A", "B") SELECT a.id, s.id FROM source_snapshots s JOIN attachments a ON a.id = s."attachmentId";
UPDATE source_snapshots SET status = 'PENDING', "processingToken" = NULL, context = NULL, skeleton = NULL, symbols = NULL, "fileTree" = NULL, "attempt" = "attempt" + 1 WHERE status IN ('READY', 'PROCESSING');

-- AlterEnum
ALTER TYPE "AttachmentPurpose" ADD VALUE 'CREDENTIAL';

-- AlterEnum
ALTER TYPE "CredentialStatus" ADD VALUE 'PENDING';

-- AlterTable
ALTER TABLE "credentials" ADD COLUMN     "attachmentId" TEXT,
ADD COLUMN     "rejectReason" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "credentials_attachmentId_key" ON "credentials"("attachmentId");

-- AddForeignKey
ALTER TABLE "credentials" ADD CONSTRAINT "credentials_attachmentId_fkey" FOREIGN KEY ("attachmentId") REFERENCES "attachments"("id") ON DELETE SET NULL ON UPDATE CASCADE;


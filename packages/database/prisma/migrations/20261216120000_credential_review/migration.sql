-- AlterEnum
ALTER TYPE "CredentialStatus" ADD VALUE 'PENDING';

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'CREDENTIAL_REVIEWED';

-- AlterTable
ALTER TABLE "credentials" ADD COLUMN     "rejectReason" TEXT;

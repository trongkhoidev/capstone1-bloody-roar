-- CreateEnum
CREATE TYPE "CredentialKind" AS ENUM ('CERTIFICATE', 'CERTIFICATION', 'EXPERIENCE', 'AWARD');

-- CreateEnum
CREATE TYPE "CredentialStatus" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED', 'REVOKED');

-- CreateTable
CREATE TABLE "credentials" (
    "id" TEXT NOT NULL,
    "developerId" TEXT NOT NULL,
    "kind" "CredentialKind" NOT NULL,
    "title" TEXT NOT NULL,
    "issuer" TEXT NOT NULL,
    "evidenceUrl" TEXT NOT NULL,
    "status" "CredentialStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "credentials_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "credentials_developerId_status_idx" ON "credentials"("developerId", "status");

-- CreateIndex
CREATE INDEX "credentials_status_createdAt_id_idx" ON "credentials"("status", "createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "credentials_developerId_evidenceUrl_key" ON "credentials"("developerId", "evidenceUrl");

-- AddForeignKey
ALTER TABLE "credentials" ADD CONSTRAINT "credentials_developerId_fkey" FOREIGN KEY ("developerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


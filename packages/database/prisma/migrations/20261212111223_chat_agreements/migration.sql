-- AlterTable
ALTER TABLE "messages" ADD COLUMN     "agreementConfirmedAt" TIMESTAMP(3),
ADD COLUMN     "agreementConfirmedById" TEXT,
ADD COLUMN     "agreementProposedAt" TIMESTAMP(3),
ADD COLUMN     "agreementProposedById" TEXT;

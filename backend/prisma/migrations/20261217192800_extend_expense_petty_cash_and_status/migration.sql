-- CreateEnum
CREATE TYPE "ExpenseStatus" AS ENUM ('POSTED', 'CANCELLED');

-- AlterTable
ALTER TABLE "Expense" ADD COLUMN     "cancellationReason" TEXT,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "isPettyCash" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "payeeName" TEXT,
ADD COLUMN     "paymentTransactionId" TEXT,
ADD COLUMN     "receiptAttachment" JSONB,
ADD COLUMN     "referenceNumber" TEXT,
ADD COLUMN     "status" "ExpenseStatus" NOT NULL DEFAULT 'POSTED';

-- CreateIndex
CREATE INDEX "Expense_businessId_status_idx" ON "Expense"("businessId", "status");

-- CreateIndex
CREATE INDEX "Expense_businessId_isPettyCash_idx" ON "Expense"("businessId", "isPettyCash");

-- CreateIndex
CREATE UNIQUE INDEX "Expense_businessId_referenceNumber_key" ON "Expense"("businessId", "referenceNumber");


-- Financial Integrity Check Constraint
ALTER TABLE "Expense"
  ADD CONSTRAINT "Expense_amount_positive_check"
  CHECK ("amount" > 0);

-- Safe Backfill for any existing Expense rows without a referenceNumber
UPDATE "Expense"
SET "referenceNumber" = 'EXP-BF-' || "id"
WHERE "referenceNumber" IS NULL;

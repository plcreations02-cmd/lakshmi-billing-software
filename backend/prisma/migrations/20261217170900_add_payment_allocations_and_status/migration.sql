-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('POSTED', 'CANCELLED');

-- AlterTable
ALTER TABLE "PaymentTransaction" ADD COLUMN     "cancellationReason" TEXT,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "status" "PaymentStatus" NOT NULL DEFAULT 'POSTED',
ADD COLUMN     "unallocatedAmount" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "PaymentAllocation" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "salesInvoiceId" TEXT,
    "purchaseBillId" TEXT,
    "allocatedAmount" DECIMAL(14,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PaymentAllocation_businessId_idx" ON "PaymentAllocation"("businessId");

-- CreateIndex
CREATE INDEX "PaymentAllocation_paymentId_idx" ON "PaymentAllocation"("paymentId");

-- CreateIndex
CREATE INDEX "PaymentAllocation_salesInvoiceId_idx" ON "PaymentAllocation"("salesInvoiceId");

-- CreateIndex
CREATE INDEX "PaymentAllocation_purchaseBillId_idx" ON "PaymentAllocation"("purchaseBillId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentAllocation_paymentId_salesInvoiceId_key" ON "PaymentAllocation"("paymentId", "salesInvoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentAllocation_paymentId_purchaseBillId_key" ON "PaymentAllocation"("paymentId", "purchaseBillId");

-- CreateIndex
CREATE INDEX "PaymentTransaction_businessId_status_idx" ON "PaymentTransaction"("businessId", "status");

-- AddForeignKey
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "PaymentTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_salesInvoiceId_fkey" FOREIGN KEY ("salesInvoiceId") REFERENCES "SalesInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_purchaseBillId_fkey" FOREIGN KEY ("purchaseBillId") REFERENCES "PurchaseBill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Financial Integrity Check Constraints
ALTER TABLE "PaymentAllocation"
  ADD CONSTRAINT "PaymentAllocation_allocatedAmount_positive_check"
  CHECK ("allocatedAmount" > 0);

ALTER TABLE "PaymentAllocation"
  ADD CONSTRAINT "PaymentAllocation_single_target_check"
  CHECK (("salesInvoiceId" IS NOT NULL AND "purchaseBillId" IS NULL) OR ("salesInvoiceId" IS NULL AND "purchaseBillId" IS NOT NULL));

-- Safe Backfill for existing single-target PaymentTransaction rows
INSERT INTO "PaymentAllocation" ("id", "businessId", "paymentId", "salesInvoiceId", "purchaseBillId", "allocatedAmount", "createdAt")
SELECT
  'bf_' || "id",
  "businessId",
  "id",
  "salesInvoiceId",
  "purchaseBillId",
  "amount",
  "createdAt"
FROM "PaymentTransaction"
WHERE "amount" > 0
  AND (("salesInvoiceId" IS NOT NULL AND "purchaseBillId" IS NULL)
    OR ("salesInvoiceId" IS NULL AND "purchaseBillId" IS NOT NULL))
ON CONFLICT DO NOTHING;

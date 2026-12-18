-- CreateEnum
CREATE TYPE "PurchaseReturnStatus" AS ENUM ('PENDING', 'APPROVED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PurchaseReturnReason" AS ENUM ('DAMAGED', 'DEFECTIVE', 'EXPIRED', 'EXCESS_STOCK', 'WRONG_ITEM', 'OTHER');

-- CreateEnum
CREATE TYPE "PurchaseReturnSettlementType" AS ENUM ('SUPPLIER_REFUND', 'SUPPLIER_CREDIT');

-- CreateTable
CREATE TABLE "PurchaseReturn" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "originalBillId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "debitNoteNumber" TEXT NOT NULL,
    "status" "PurchaseReturnStatus" NOT NULL DEFAULT 'PENDING',
    "reason" "PurchaseReturnReason" NOT NULL DEFAULT 'OTHER',
    "notes" TEXT,
    "settlementType" "PurchaseReturnSettlementType" NOT NULL DEFAULT 'SUPPLIER_CREDIT',
    "refundMode" "PaymentMode",
    "gstType" TEXT NOT NULL DEFAULT 'INTRA_STATE',
    "subtotal" DECIMAL(14,2) NOT NULL,
    "discountAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "cgstAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "sgstAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "igstAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "taxAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "totalAmount" DECIMAL(14,2) NOT NULL,
    "refundAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "creditAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "remainingCreditAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "paymentTransactionId" TEXT,
    "returnedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedAt" TIMESTAMP(3),
    "approvedByUserId" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancellationReason" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PurchaseReturn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseReturnItem" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "purchaseReturnId" TEXT NOT NULL,
    "originalBillItemId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "unitCost" DECIMAL(14,2) NOT NULL,
    "costPriceSnapshot" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "discountAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "taxRate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "taxAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "lineTotal" DECIMAL(14,2) NOT NULL,
    "batchNumber" TEXT,
    "condition" "ReturnItemCondition" NOT NULL DEFAULT 'SALEABLE',
    "reason" "PurchaseReturnReason",
    "deductedFromWarehouse" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "PurchaseReturnItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseReturnCreditApplication" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "purchaseReturnId" TEXT NOT NULL,
    "purchaseBillId" TEXT NOT NULL,
    "appliedAmount" DECIMAL(14,2) NOT NULL,
    "notes" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PurchaseReturnCreditApplication_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PurchaseReturn_businessId_returnedAt_idx" ON "PurchaseReturn"("businessId", "returnedAt");

-- CreateIndex
CREATE INDEX "PurchaseReturn_businessId_status_idx" ON "PurchaseReturn"("businessId", "status");

-- CreateIndex
CREATE INDEX "PurchaseReturn_originalBillId_idx" ON "PurchaseReturn"("originalBillId");

-- CreateIndex
CREATE INDEX "PurchaseReturn_supplierId_idx" ON "PurchaseReturn"("supplierId");

-- CreateIndex
CREATE INDEX "PurchaseReturn_branchId_idx" ON "PurchaseReturn"("branchId");

-- CreateIndex
CREATE INDEX "PurchaseReturn_warehouseId_idx" ON "PurchaseReturn"("warehouseId");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseReturn_businessId_debitNoteNumber_key" ON "PurchaseReturn"("businessId", "debitNoteNumber");

-- CreateIndex
CREATE INDEX "PurchaseReturnItem_businessId_idx" ON "PurchaseReturnItem"("businessId");

-- CreateIndex
CREATE INDEX "PurchaseReturnItem_purchaseReturnId_idx" ON "PurchaseReturnItem"("purchaseReturnId");

-- CreateIndex
CREATE INDEX "PurchaseReturnItem_originalBillItemId_idx" ON "PurchaseReturnItem"("originalBillItemId");

-- CreateIndex
CREATE INDEX "PurchaseReturnItem_productId_idx" ON "PurchaseReturnItem"("productId");

-- CreateIndex
CREATE INDEX "PurchaseReturnCreditApplication_businessId_idx" ON "PurchaseReturnCreditApplication"("businessId");

-- CreateIndex
CREATE INDEX "PurchaseReturnCreditApplication_purchaseReturnId_idx" ON "PurchaseReturnCreditApplication"("purchaseReturnId");

-- CreateIndex
CREATE INDEX "PurchaseReturnCreditApplication_purchaseBillId_idx" ON "PurchaseReturnCreditApplication"("purchaseBillId");

-- AddForeignKey
ALTER TABLE "PurchaseReturn" ADD CONSTRAINT "PurchaseReturn_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturn" ADD CONSTRAINT "PurchaseReturn_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturn" ADD CONSTRAINT "PurchaseReturn_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "Warehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturn" ADD CONSTRAINT "PurchaseReturn_originalBillId_fkey" FOREIGN KEY ("originalBillId") REFERENCES "PurchaseBill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturn" ADD CONSTRAINT "PurchaseReturn_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturn" ADD CONSTRAINT "PurchaseReturn_approvedByUserId_fkey" FOREIGN KEY ("approvedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturn" ADD CONSTRAINT "PurchaseReturn_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturnItem" ADD CONSTRAINT "PurchaseReturnItem_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturnItem" ADD CONSTRAINT "PurchaseReturnItem_purchaseReturnId_fkey" FOREIGN KEY ("purchaseReturnId") REFERENCES "PurchaseReturn"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturnItem" ADD CONSTRAINT "PurchaseReturnItem_originalBillItemId_fkey" FOREIGN KEY ("originalBillItemId") REFERENCES "PurchaseBillItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturnItem" ADD CONSTRAINT "PurchaseReturnItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturnCreditApplication" ADD CONSTRAINT "PurchaseReturnCreditApplication_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturnCreditApplication" ADD CONSTRAINT "PurchaseReturnCreditApplication_purchaseReturnId_fkey" FOREIGN KEY ("purchaseReturnId") REFERENCES "PurchaseReturn"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturnCreditApplication" ADD CONSTRAINT "PurchaseReturnCreditApplication_purchaseBillId_fkey" FOREIGN KEY ("purchaseBillId") REFERENCES "PurchaseBill"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturnCreditApplication" ADD CONSTRAINT "PurchaseReturnCreditApplication_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Financial Integrity Check Constraints
ALTER TABLE "PurchaseReturn" ADD CONSTRAINT "PurchaseReturn_totalAmount_positive_check" CHECK ("totalAmount" > 0);
ALTER TABLE "PurchaseReturn" ADD CONSTRAINT "PurchaseReturn_remainingCredit_non_negative_check" CHECK ("remainingCreditAmount" >= 0);
ALTER TABLE "PurchaseReturnItem" ADD CONSTRAINT "PurchaseReturnItem_quantity_positive_check" CHECK ("quantity" > 0);
ALTER TABLE "PurchaseReturnCreditApplication" ADD CONSTRAINT "PurchaseReturnCreditApplication_amount_positive_check" CHECK ("appliedAmount" > 0);

-- CreateEnum
CREATE TYPE "GstRegistrationType" AS ENUM ('REGULAR', 'COMPOSITION', 'UNREGISTERED');

-- CreateEnum
CREATE TYPE "GstFilingFrequency" AS ENUM ('MONTHLY', 'QUARTERLY');

-- CreateEnum
CREATE TYPE "GstSupplyCategory" AS ENUM ('TAXABLE', 'NIL_RATED', 'EXEMPT', 'NON_GST', 'ZERO_RATED');

-- CreateEnum
CREATE TYPE "GstReturnType" AS ENUM ('GSTR1', 'GSTR3B');

-- CreateEnum
CREATE TYPE "GstFilingStatus" AS ENUM ('DRAFT', 'REVIEWED', 'FILED', 'REOPENED');

-- CreateEnum
CREATE TYPE "ItcEligibilityStatus" AS ENUM ('ELIGIBLE', 'INELIGIBLE', 'REVERSED');

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "cessRate" DECIMAL(5,2) NOT NULL DEFAULT 0,
ADD COLUMN     "gstSupplyCategory" "GstSupplyCategory" NOT NULL DEFAULT 'TAXABLE';

-- AlterTable
ALTER TABLE "PurchaseBill" ADD COLUMN     "isReverseCharge" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "itcEligibility" "ItcEligibilityStatus" NOT NULL DEFAULT 'ELIGIBLE',
ADD COLUMN     "itcIneligibleReason" TEXT,
ADD COLUMN     "placeOfSupplyStateCode" TEXT,
ADD COLUMN     "supplierInvoiceNumber" TEXT;

-- AlterTable
ALTER TABLE "SalesInvoice" ADD COLUMN     "gstSupplyCategory" "GstSupplyCategory" NOT NULL DEFAULT 'TAXABLE',
ADD COLUMN     "isExport" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "isReverseCharge" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "placeOfSupplyStateCode" TEXT;

-- CreateTable
CREATE TABLE "GstSetting" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "gstin" TEXT,
    "legalName" TEXT,
    "tradeName" TEXT,
    "stateCode" TEXT,
    "registrationType" "GstRegistrationType" NOT NULL DEFAULT 'REGULAR',
    "filingFrequency" "GstFilingFrequency" NOT NULL DEFAULT 'MONTHLY',
    "defaultPlaceOfSupply" TEXT,
    "reverseChargeDefault" BOOLEAN NOT NULL DEFAULT false,
    "compositionRate" DECIMAL(5,2),
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GstSetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GstFilingRecord" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT,
    "returnType" "GstReturnType" NOT NULL,
    "periodKey" TEXT NOT NULL,
    "financialYear" TEXT NOT NULL,
    "fromDate" TIMESTAMP(3) NOT NULL,
    "toDate" TIMESTAMP(3) NOT NULL,
    "status" "GstFilingStatus" NOT NULL DEFAULT 'DRAFT',
    "summarySnapshot" JSONB,
    "acknowledgementNumber" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewedByUserId" TEXT,
    "filedAt" TIMESTAMP(3),
    "filedByUserId" TEXT,
    "reopenedAt" TIMESTAMP(3),
    "reopenReason" TEXT,
    "reopenedByUserId" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GstFilingRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GstSetting_businessId_key" ON "GstSetting"("businessId");

-- CreateIndex
CREATE INDEX "GstFilingRecord_businessId_financialYear_idx" ON "GstFilingRecord"("businessId", "financialYear");

-- CreateIndex
CREATE INDEX "GstFilingRecord_businessId_status_idx" ON "GstFilingRecord"("businessId", "status");

-- CreateIndex
CREATE INDEX "GstFilingRecord_branchId_idx" ON "GstFilingRecord"("branchId");

-- CreateIndex
CREATE UNIQUE INDEX "GstFilingRecord_businessId_returnType_periodKey_key" ON "GstFilingRecord"("businessId", "returnType", "periodKey");

-- AddForeignKey
ALTER TABLE "GstSetting" ADD CONSTRAINT "GstSetting_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GstSetting" ADD CONSTRAINT "GstSetting_updatedByUserId_fkey" FOREIGN KEY ("updatedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GstFilingRecord" ADD CONSTRAINT "GstFilingRecord_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GstFilingRecord" ADD CONSTRAINT "GstFilingRecord_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GstFilingRecord" ADD CONSTRAINT "GstFilingRecord_reviewedByUserId_fkey" FOREIGN KEY ("reviewedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GstFilingRecord" ADD CONSTRAINT "GstFilingRecord_filedByUserId_fkey" FOREIGN KEY ("filedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GstFilingRecord" ADD CONSTRAINT "GstFilingRecord_reopenedByUserId_fkey" FOREIGN KEY ("reopenedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Check Constraints
ALTER TABLE "Product" ADD CONSTRAINT "Product_cessRate_chk" CHECK ("cessRate" >= 0);
ALTER TABLE "GstSetting" ADD CONSTRAINT "GstSetting_compositionRate_chk" CHECK ("compositionRate" IS NULL OR ("compositionRate" >= 0 AND "compositionRate" <= 100));

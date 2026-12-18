-- CreateEnum
CREATE TYPE "PricingAdjustmentType" AS ENUM ('FIXED_PRICE', 'PERCENTAGE_DISCOUNT', 'FIXED_DISCOUNT');

-- CreateEnum
CREATE TYPE "DiscountScope" AS ENUM ('PRODUCT', 'INVOICE', 'CUSTOMER', 'TIER', 'BUSINESS_DEFAULT');

-- CreateEnum
CREATE TYPE "DiscountValueType" AS ENUM ('PERCENTAGE', 'FIXED');

-- CreateEnum
CREATE TYPE "LoyaltyEarnTrigger" AS ENUM ('PAID_ONLY', 'PARTIAL_OR_PAID', 'ANY_POSTED');

-- CreateEnum
CREATE TYPE "LoyaltyTransactionType" AS ENUM ('EARN', 'REDEEM', 'REVERSAL_RETURN', 'REVERSAL_CANCEL', 'MANUAL_ADJUST', 'EXPIRE');

-- AlterTable
ALTER TABLE "Party" ADD COLUMN     "loyaltyPointsBalance" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "pricingTierId" TEXT;

-- AlterTable
ALTER TABLE "SalesInvoice" ADD COLUMN     "appliedDiscountRuleId" TEXT,
ADD COLUMN     "discountOverrideByUserId" TEXT,
ADD COLUMN     "discountReason" TEXT,
ADD COLUMN     "loyaltyDiscountAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
ADD COLUMN     "loyaltyPointsEarned" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "loyaltyPointsRedeemed" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "pricingTierId" TEXT,
ADD COLUMN     "pricingTierNameSnapshot" TEXT;

-- AlterTable
ALTER TABLE "SalesInvoiceItem" ADD COLUMN     "appliedDiscountRuleId" TEXT,
ADD COLUMN     "baseUnitPrice" DECIMAL(14,2),
ADD COLUMN     "pricingSource" TEXT;

-- AlterTable
ALTER TABLE "SalesReturn" ADD COLUMN     "loyaltyPointsReversed" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "PricingTier" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "adjustmentType" "PricingAdjustmentType" NOT NULL DEFAULT 'PERCENTAGE_DISCOUNT',
    "adjustmentValue" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "effectiveFrom" TIMESTAMP(3),
    "effectiveTo" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PricingTier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TierProductPrice" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "tierId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "adjustmentType" "PricingAdjustmentType" NOT NULL DEFAULT 'FIXED_PRICE',
    "customPrice" DECIMAL(14,2),
    "adjustmentValue" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "effectiveFrom" TIMESTAMP(3),
    "effectiveTo" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TierProductPrice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CustomerProductPrice" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "partyId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "customPrice" DECIMAL(14,2) NOT NULL,
    "effectiveFrom" TIMESTAMP(3),
    "effectiveTo" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomerProductPrice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BusinessDiscountSetting" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "defaultDiscountType" "DiscountValueType" NOT NULL DEFAULT 'PERCENTAGE',
    "defaultDiscountValue" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "minDiscountPercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "maxDiscountPercent" DECIMAL(5,2) NOT NULL DEFAULT 50,
    "maxInvoiceDiscountAmount" DECIMAL(14,2),
    "allowManualOverride" BOOLEAN NOT NULL DEFAULT true,
    "allowStaffDiscounts" BOOLEAN NOT NULL DEFAULT false,
    "staffMaxDiscountPercent" DECIMAL(5,2) NOT NULL DEFAULT 10,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BusinessDiscountSetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DiscountRule" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "scope" "DiscountScope" NOT NULL,
    "valueType" "DiscountValueType" NOT NULL,
    "value" DECIMAL(14,2) NOT NULL,
    "minDiscountPercent" DECIMAL(5,2),
    "maxDiscountPercent" DECIMAL(5,2),
    "maxDiscountAmount" DECIMAL(14,2),
    "minOrderAmount" DECIMAL(14,2),
    "productId" TEXT,
    "partyId" TEXT,
    "tierId" TEXT,
    "priority" INTEGER NOT NULL DEFAULT 100,
    "stackable" BOOLEAN NOT NULL DEFAULT false,
    "effectiveFrom" TIMESTAMP(3),
    "effectiveTo" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "reason" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DiscountRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoyaltySetting" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "isEnabled" BOOLEAN NOT NULL DEFAULT false,
    "earnAmountPerPoint" DECIMAL(14,2) NOT NULL DEFAULT 100,
    "pointsPerUnit" INTEGER NOT NULL DEFAULT 1,
    "pointValueInCurrency" DECIMAL(14,4) NOT NULL DEFAULT 1,
    "minRedemptionPoints" INTEGER NOT NULL DEFAULT 10,
    "maxRedemptionPerInvoicePoints" INTEGER,
    "maxRedemptionPercentOfInvoice" DECIMAL(5,2),
    "pointsExpiryDays" INTEGER,
    "earnTrigger" "LoyaltyEarnTrigger" NOT NULL DEFAULT 'PAID_ONLY',
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LoyaltySetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LoyaltyTransaction" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT,
    "partyId" TEXT NOT NULL,
    "salesInvoiceId" TEXT,
    "salesReturnId" TEXT,
    "type" "LoyaltyTransactionType" NOT NULL,
    "points" INTEGER NOT NULL,
    "balanceAfter" INTEGER NOT NULL,
    "monetaryValue" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "reason" TEXT,
    "idempotencyKey" TEXT,
    "expiresAt" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LoyaltyTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PricingTier_businessId_isActive_idx" ON "PricingTier"("businessId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "PricingTier_businessId_name_key" ON "PricingTier"("businessId", "name");

-- CreateIndex
CREATE INDEX "TierProductPrice_businessId_idx" ON "TierProductPrice"("businessId");

-- CreateIndex
CREATE INDEX "TierProductPrice_productId_idx" ON "TierProductPrice"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "TierProductPrice_tierId_productId_key" ON "TierProductPrice"("tierId", "productId");

-- CreateIndex
CREATE INDEX "CustomerProductPrice_businessId_idx" ON "CustomerProductPrice"("businessId");

-- CreateIndex
CREATE INDEX "CustomerProductPrice_productId_idx" ON "CustomerProductPrice"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerProductPrice_partyId_productId_key" ON "CustomerProductPrice"("partyId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "BusinessDiscountSetting_businessId_key" ON "BusinessDiscountSetting"("businessId");

-- CreateIndex
CREATE INDEX "DiscountRule_businessId_isActive_idx" ON "DiscountRule"("businessId", "isActive");

-- CreateIndex
CREATE INDEX "DiscountRule_businessId_scope_idx" ON "DiscountRule"("businessId", "scope");

-- CreateIndex
CREATE INDEX "DiscountRule_productId_idx" ON "DiscountRule"("productId");

-- CreateIndex
CREATE INDEX "DiscountRule_partyId_idx" ON "DiscountRule"("partyId");

-- CreateIndex
CREATE INDEX "DiscountRule_tierId_idx" ON "DiscountRule"("tierId");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltySetting_businessId_key" ON "LoyaltySetting"("businessId");

-- CreateIndex
CREATE INDEX "LoyaltyTransaction_businessId_partyId_createdAt_idx" ON "LoyaltyTransaction"("businessId", "partyId", "createdAt");

-- CreateIndex
CREATE INDEX "LoyaltyTransaction_salesInvoiceId_idx" ON "LoyaltyTransaction"("salesInvoiceId");

-- CreateIndex
CREATE INDEX "LoyaltyTransaction_salesReturnId_idx" ON "LoyaltyTransaction"("salesReturnId");

-- CreateIndex
CREATE UNIQUE INDEX "LoyaltyTransaction_businessId_idempotencyKey_key" ON "LoyaltyTransaction"("businessId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "Party_pricingTierId_idx" ON "Party"("pricingTierId");

-- AddForeignKey
ALTER TABLE "Party" ADD CONSTRAINT "Party_pricingTierId_fkey" FOREIGN KEY ("pricingTierId") REFERENCES "PricingTier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesInvoice" ADD CONSTRAINT "SalesInvoice_pricingTierId_fkey" FOREIGN KEY ("pricingTierId") REFERENCES "PricingTier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesInvoice" ADD CONSTRAINT "SalesInvoice_discountOverrideByUserId_fkey" FOREIGN KEY ("discountOverrideByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PricingTier" ADD CONSTRAINT "PricingTier_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TierProductPrice" ADD CONSTRAINT "TierProductPrice_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TierProductPrice" ADD CONSTRAINT "TierProductPrice_tierId_fkey" FOREIGN KEY ("tierId") REFERENCES "PricingTier"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TierProductPrice" ADD CONSTRAINT "TierProductPrice_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerProductPrice" ADD CONSTRAINT "CustomerProductPrice_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerProductPrice" ADD CONSTRAINT "CustomerProductPrice_partyId_fkey" FOREIGN KEY ("partyId") REFERENCES "Party"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerProductPrice" ADD CONSTRAINT "CustomerProductPrice_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessDiscountSetting" ADD CONSTRAINT "BusinessDiscountSetting_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessDiscountSetting" ADD CONSTRAINT "BusinessDiscountSetting_updatedByUserId_fkey" FOREIGN KEY ("updatedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscountRule" ADD CONSTRAINT "DiscountRule_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscountRule" ADD CONSTRAINT "DiscountRule_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscountRule" ADD CONSTRAINT "DiscountRule_partyId_fkey" FOREIGN KEY ("partyId") REFERENCES "Party"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscountRule" ADD CONSTRAINT "DiscountRule_tierId_fkey" FOREIGN KEY ("tierId") REFERENCES "PricingTier"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DiscountRule" ADD CONSTRAINT "DiscountRule_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltySetting" ADD CONSTRAINT "LoyaltySetting_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltySetting" ADD CONSTRAINT "LoyaltySetting_updatedByUserId_fkey" FOREIGN KEY ("updatedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyTransaction" ADD CONSTRAINT "LoyaltyTransaction_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyTransaction" ADD CONSTRAINT "LoyaltyTransaction_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyTransaction" ADD CONSTRAINT "LoyaltyTransaction_partyId_fkey" FOREIGN KEY ("partyId") REFERENCES "Party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyTransaction" ADD CONSTRAINT "LoyaltyTransaction_salesInvoiceId_fkey" FOREIGN KEY ("salesInvoiceId") REFERENCES "SalesInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyTransaction" ADD CONSTRAINT "LoyaltyTransaction_salesReturnId_fkey" FOREIGN KEY ("salesReturnId") REFERENCES "SalesReturn"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LoyaltyTransaction" ADD CONSTRAINT "LoyaltyTransaction_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Check Constraints
ALTER TABLE "Party" ADD CONSTRAINT "Party_loyaltyPointsBalance_chk" CHECK ("loyaltyPointsBalance" >= 0);
ALTER TABLE "SalesInvoice" ADD CONSTRAINT "SalesInvoice_loyaltyPointsRedeemed_chk" CHECK ("loyaltyPointsRedeemed" >= 0);
ALTER TABLE "SalesInvoice" ADD CONSTRAINT "SalesInvoice_loyaltyDiscountAmount_chk" CHECK ("loyaltyDiscountAmount" >= 0);
ALTER TABLE "SalesInvoice" ADD CONSTRAINT "SalesInvoice_loyaltyPointsEarned_chk" CHECK ("loyaltyPointsEarned" >= 0);
ALTER TABLE "SalesReturn" ADD CONSTRAINT "SalesReturn_loyaltyPointsReversed_chk" CHECK ("loyaltyPointsReversed" >= 0);
ALTER TABLE "LoyaltySetting" ADD CONSTRAINT "LoyaltySetting_earnAmountPerPoint_chk" CHECK ("earnAmountPerPoint" > 0);
ALTER TABLE "LoyaltySetting" ADD CONSTRAINT "LoyaltySetting_pointsPerUnit_chk" CHECK ("pointsPerUnit" > 0);
ALTER TABLE "LoyaltySetting" ADD CONSTRAINT "LoyaltySetting_pointValueInCurrency_chk" CHECK ("pointValueInCurrency" >= 0);

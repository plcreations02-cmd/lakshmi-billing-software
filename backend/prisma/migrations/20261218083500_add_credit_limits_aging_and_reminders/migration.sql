-- CreateEnum
CREATE TYPE "ReminderChannel" AS ENUM ('IN_APP', 'EMAIL', 'SMS', 'WHATSAPP');

-- CreateEnum
CREATE TYPE "ReminderStatus" AS ENUM ('RECORDED', 'SENT', 'FAILED');

-- AlterTable
ALTER TABLE "Party" ADD COLUMN     "creditBlockEnabled" BOOLEAN,
ADD COLUMN     "creditWarningThresholdPercent" DECIMAL(5,2),
ADD COLUMN     "isCreditUnlimited" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "SalesInvoice" ADD COLUMN     "creditOverrideAt" TIMESTAMP(3),
ADD COLUMN     "creditOverrideByUserId" TEXT,
ADD COLUMN     "creditOverrideReason" TEXT;

-- CreateTable
CREATE TABLE "BusinessCreditSetting" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "defaultCreditLimit" DECIMAL(14,2),
    "defaultUnlimited" BOOLEAN NOT NULL DEFAULT true,
    "warningThresholdPercent" DECIMAL(5,2) NOT NULL DEFAULT 80,
    "blockOnLimitExceeded" BOOLEAN NOT NULL DEFAULT true,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BusinessCreditSetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReminderSetting" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "upcomingDaysBefore" INTEGER NOT NULL DEFAULT 3,
    "overdueIntervalsDays" JSONB NOT NULL DEFAULT '[1, 7, 15, 30]',
    "defaultChannel" "ReminderChannel" NOT NULL DEFAULT 'IN_APP',
    "autoRemindersEnabled" BOOLEAN NOT NULL DEFAULT true,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReminderSetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentReminder" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT,
    "partyId" TEXT NOT NULL,
    "invoiceId" TEXT,
    "channel" "ReminderChannel" NOT NULL DEFAULT 'IN_APP',
    "status" "ReminderStatus" NOT NULL DEFAULT 'RECORDED',
    "recipient" TEXT,
    "periodKey" TEXT NOT NULL,
    "dueDateSnapshot" TIMESTAMP(3),
    "outstandingSnapshot" DECIMAL(14,2) NOT NULL,
    "message" TEXT NOT NULL,
    "failureReason" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentReminder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BusinessCreditSetting_businessId_key" ON "BusinessCreditSetting"("businessId");

-- CreateIndex
CREATE UNIQUE INDEX "ReminderSetting_businessId_key" ON "ReminderSetting"("businessId");

-- CreateIndex
CREATE INDEX "PaymentReminder_businessId_createdAt_idx" ON "PaymentReminder"("businessId", "createdAt");

-- CreateIndex
CREATE INDEX "PaymentReminder_partyId_idx" ON "PaymentReminder"("partyId");

-- CreateIndex
CREATE INDEX "PaymentReminder_invoiceId_idx" ON "PaymentReminder"("invoiceId");

-- CreateIndex
CREATE INDEX "PaymentReminder_status_idx" ON "PaymentReminder"("status");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentReminder_businessId_invoiceId_periodKey_key" ON "PaymentReminder"("businessId", "invoiceId", "periodKey");

-- AddForeignKey
ALTER TABLE "SalesInvoice" ADD CONSTRAINT "SalesInvoice_creditOverrideByUserId_fkey" FOREIGN KEY ("creditOverrideByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessCreditSetting" ADD CONSTRAINT "BusinessCreditSetting_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessCreditSetting" ADD CONSTRAINT "BusinessCreditSetting_updatedByUserId_fkey" FOREIGN KEY ("updatedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReminderSetting" ADD CONSTRAINT "ReminderSetting_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReminderSetting" ADD CONSTRAINT "ReminderSetting_updatedByUserId_fkey" FOREIGN KEY ("updatedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentReminder" ADD CONSTRAINT "PaymentReminder_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentReminder" ADD CONSTRAINT "PaymentReminder_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentReminder" ADD CONSTRAINT "PaymentReminder_partyId_fkey" FOREIGN KEY ("partyId") REFERENCES "Party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentReminder" ADD CONSTRAINT "PaymentReminder_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "SalesInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentReminder" ADD CONSTRAINT "PaymentReminder_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Check Constraints
ALTER TABLE "Party" ADD CONSTRAINT "Party_creditWarningThresholdPercent_chk" CHECK ("creditWarningThresholdPercent" IS NULL OR ("creditWarningThresholdPercent" >= 0 AND "creditWarningThresholdPercent" <= 100));
ALTER TABLE "BusinessCreditSetting" ADD CONSTRAINT "BusinessCreditSetting_defaultCreditLimit_chk" CHECK ("defaultCreditLimit" IS NULL OR "defaultCreditLimit" >= 0);
ALTER TABLE "BusinessCreditSetting" ADD CONSTRAINT "BusinessCreditSetting_warningThresholdPercent_chk" CHECK ("warningThresholdPercent" >= 0 AND "warningThresholdPercent" <= 100);
ALTER TABLE "ReminderSetting" ADD CONSTRAINT "ReminderSetting_upcomingDaysBefore_chk" CHECK ("upcomingDaysBefore" >= 0);
ALTER TABLE "PaymentReminder" ADD CONSTRAINT "PaymentReminder_outstandingSnapshot_chk" CHECK ("outstandingSnapshot" >= 0);

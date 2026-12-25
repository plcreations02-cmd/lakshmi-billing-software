import { Module } from '@nestjs/common';
import { HealthController } from './health/health.controller';
import { AccountingReportsModule } from './modules/accounting-reports/accounting-reports.module';
import { BusinessSettingsModule } from './modules/business-settings/business-settings.module';
import { CatalogInventoryModule } from './modules/catalog-inventory/catalog-inventory.module';
import { CreditAgingRemindersModule } from './modules/credit-aging-reminders/credit-aging-reminders.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { ExpensesModule } from './modules/expenses/expenses.module';
import { GstReportsModule } from './modules/gst-reports/gst-reports.module';
import { IdentityAccessModule } from './modules/identity-access/identity-access.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { PartiesModule } from './modules/parties/parties.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { PricingDiscountsLoyaltyModule } from './modules/pricing-discounts-loyalty/pricing-discounts-loyalty.module';
import { PurchasesModule } from './modules/purchases/purchases.module';
import { PurchaseReturnsModule } from './modules/purchase-returns/purchase-returns.module';
import { SalesDocumentsModule } from './modules/sales-documents/sales-documents.module';
import { SalesInvoicingModule } from './modules/sales-invoicing/sales-invoicing.module';
import { SalesReturnsModule } from './modules/sales-returns/sales-returns.module';
import { PrismaModule } from './prisma/prisma.module';

@Module({
  imports: [
    PrismaModule,
    AccountingReportsModule,
    IdentityAccessModule,
    BusinessSettingsModule,
    CatalogInventoryModule,
    CreditAgingRemindersModule,
    DashboardModule,
    ExpensesModule,
    GstReportsModule,
    NotificationsModule,
    PartiesModule,
    PaymentsModule,
    PricingDiscountsLoyaltyModule,
    PurchasesModule,
    PurchaseReturnsModule,
    SalesDocumentsModule,
    SalesInvoicingModule,
    SalesReturnsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}

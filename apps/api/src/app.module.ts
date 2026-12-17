import { Module } from '@nestjs/common';
import { HealthController } from './health/health.controller';
import { BusinessSettingsModule } from './modules/business-settings/business-settings.module';
import { CatalogInventoryModule } from './modules/catalog-inventory/catalog-inventory.module';
import { DashboardModule } from './modules/dashboard/dashboard.module';
import { IdentityAccessModule } from './modules/identity-access/identity-access.module';
import { PartiesModule } from './modules/parties/parties.module';
import { SalesInvoicingModule } from './modules/sales-invoicing/sales-invoicing.module';
import { PrismaModule } from './prisma/prisma.module';

@Module({
  imports: [
    PrismaModule,
    IdentityAccessModule,
    BusinessSettingsModule,
    CatalogInventoryModule,
    DashboardModule,
    PartiesModule,
    SalesInvoicingModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}

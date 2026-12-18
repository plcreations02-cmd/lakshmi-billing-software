import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { AccountingReportsModule } from '../accounting-reports/accounting-reports.module';
import { CreditAgingRemindersModule } from '../credit-aging-reminders/credit-aging-reminders.module';
import { PricingDiscountsLoyaltyModule } from '../pricing-discounts-loyalty/pricing-discounts-loyalty.module';
import { SalesController } from './sales.controller';
import { SalesService } from './sales.service';

@Module({
  imports: [
    PrismaModule,
    AccountingReportsModule,
    CreditAgingRemindersModule,
    PricingDiscountsLoyaltyModule,
  ],
  controllers: [SalesController],
  providers: [SalesService],
  exports: [SalesService],
})
export class SalesInvoicingModule {}

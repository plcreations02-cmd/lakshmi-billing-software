import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { AccountingReportsModule } from '../accounting-reports/accounting-reports.module';
import { PricingDiscountsLoyaltyModule } from '../pricing-discounts-loyalty/pricing-discounts-loyalty.module';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';

@Module({
  imports: [PrismaModule, AccountingReportsModule, PricingDiscountsLoyaltyModule],
  controllers: [PaymentsController],
  providers: [PaymentsService],
  exports: [PaymentsService],
})
export class PaymentsModule {}

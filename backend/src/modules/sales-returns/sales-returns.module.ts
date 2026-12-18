import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { PricingDiscountsLoyaltyModule } from '../pricing-discounts-loyalty/pricing-discounts-loyalty.module';
import { SalesReturnApprovalGuard } from './sales-return-approval.guard';
import { SalesReturnsController } from './sales-returns.controller';
import { SalesReturnsService } from './sales-returns.service';

@Module({
  imports: [PrismaModule, PricingDiscountsLoyaltyModule],
  controllers: [SalesReturnsController],
  providers: [SalesReturnsService, SalesReturnApprovalGuard],
  exports: [SalesReturnsService],
})
export class SalesReturnsModule {}

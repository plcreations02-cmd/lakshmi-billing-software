import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { DiscountsController } from './discounts.controller';
import { DiscountsService } from './discounts.service';
import { LoyaltyController } from './loyalty.controller';
import { LoyaltyService } from './loyalty.service';
import { PdlRoleGuard } from './pdl.role-guard';
import { PricingController } from './pricing.controller';
import { PricingService } from './pricing.service';

@Module({
  imports: [PrismaModule],
  controllers: [PricingController, DiscountsController, LoyaltyController],
  providers: [PricingService, DiscountsService, LoyaltyService, PdlRoleGuard],
  exports: [PricingService, DiscountsService, LoyaltyService],
})
export class PricingDiscountsLoyaltyModule {}

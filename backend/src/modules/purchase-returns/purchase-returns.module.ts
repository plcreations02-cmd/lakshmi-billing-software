import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { PurchaseReturnApprovalGuard } from './purchase-return-approval.guard';
import { PurchaseReturnsController } from './purchase-returns.controller';
import { PurchaseReturnsService } from './purchase-returns.service';

@Module({
  imports: [PrismaModule],
  controllers: [PurchaseReturnsController],
  providers: [PurchaseReturnsService, PurchaseReturnApprovalGuard],
  exports: [PurchaseReturnsService],
})
export class PurchaseReturnsModule {}

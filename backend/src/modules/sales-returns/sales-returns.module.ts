import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { SalesReturnApprovalGuard } from './sales-return-approval.guard';
import { SalesReturnsController } from './sales-returns.controller';
import { SalesReturnsService } from './sales-returns.service';

@Module({
  imports: [PrismaModule],
  controllers: [SalesReturnsController],
  providers: [SalesReturnsService, SalesReturnApprovalGuard],
  exports: [SalesReturnsService],
})
export class SalesReturnsModule {}

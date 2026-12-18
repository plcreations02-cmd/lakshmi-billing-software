import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { AccountingController } from './accounting.controller';
import { AccountingRoleGuard } from './accounting.role-guard';
import { AccountingService } from './accounting.service';

@Module({
  imports: [PrismaModule],
  controllers: [AccountingController],
  providers: [AccountingService, AccountingRoleGuard],
  exports: [AccountingService],
})
export class AccountingReportsModule {}

import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { AccountingReportsModule } from '../accounting-reports/accounting-reports.module';
import { ExpenseRoleGuard } from './expense-role.guard';
import { ExpensesController } from './expenses.controller';
import { ExpensesService } from './expenses.service';

@Module({
  imports: [PrismaModule, AccountingReportsModule],
  controllers: [ExpensesController],
  providers: [ExpensesService, ExpenseRoleGuard],
  exports: [ExpensesService],
})
export class ExpensesModule {}

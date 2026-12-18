import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { AgingController } from './aging.controller';
import { AgingService } from './aging.service';
import { CreditAgingRoleGuard } from './credit-aging.role-guard';
import { CreditController } from './credit.controller';
import { CreditService } from './credit.service';
import { RemindersController } from './reminders.controller';
import { RemindersService } from './reminders.service';

@Module({
  imports: [PrismaModule],
  controllers: [CreditController, AgingController, RemindersController],
  providers: [
    CreditService,
    AgingService,
    RemindersService,
    CreditAgingRoleGuard,
  ],
  exports: [CreditService, AgingService, RemindersService],
})
export class CreditAgingRemindersModule {}

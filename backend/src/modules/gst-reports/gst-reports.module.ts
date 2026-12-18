import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { GstController } from './gst.controller';
import { GstRoleGuard } from './gst.role-guard';
import { GstService } from './gst.service';

@Module({
  imports: [PrismaModule],
  controllers: [GstController],
  providers: [GstService, GstRoleGuard],
  exports: [GstService],
})
export class GstReportsModule {}

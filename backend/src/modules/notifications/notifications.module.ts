import { Global, Module } from '@nestjs/common';
import { NotificationsAdminGuard } from './notifications-admin.guard';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';

@Global()
@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService, NotificationsAdminGuard],
  exports: [NotificationsService],
})
export class NotificationsModule {}

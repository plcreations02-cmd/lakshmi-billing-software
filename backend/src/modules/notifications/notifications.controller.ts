import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { BusinessScopeGuard } from '../identity-access/business-scope.guard';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../identity-access/current-user.decorator';
import { JwtAuthGuard } from '../identity-access/jwt-auth.guard';
import { NotificationsAdminGuard } from './notifications-admin.guard';
import {
  ArchiveNotificationDto,
  ArchiveNotificationInput,
  ArchiveNotificationSchema,
  CreateTemplateDto,
  CreateTemplateInput,
  CreateTemplateSchema,
  ListNotificationsQuery,
  ListNotificationsQuerySchema,
  ListOutboxQuery,
  ListOutboxQuerySchema,
  MarkNotificationReadDto,
  MarkNotificationReadInput,
  MarkNotificationReadSchema,
  ProcessOutboxDto,
  ProcessOutboxInput,
  ProcessOutboxSchema,
  SendTestNotificationDto,
  SendTestNotificationInput,
  SendTestNotificationSchema,
  UpdateEmailConfigDto,
  UpdateEmailConfigInput,
  UpdateEmailConfigSchema,
  UpdatePreferencesDto,
  UpdatePreferencesInput,
  UpdatePreferencesSchema,
  UpdateTemplateDto,
  UpdateTemplateInput,
  UpdateTemplateSchema,
} from './notifications.schemas';
import { NotificationsService } from './notifications.service';

@ApiTags('Notifications')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, BusinessScopeGuard)
@Controller('api/notifications')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  // ---------------------------------------------------------------------------
  // User Notification Centre (any authenticated user in business)
  // ---------------------------------------------------------------------------

  @Get()
  @ApiOperation({ summary: 'List in-app notifications for the current user' })
  @ApiResponse({ status: 200, description: 'Notifications list returned' })
  async listMyNotifications(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(ListNotificationsQuerySchema))
    query: ListNotificationsQuery,
  ) {
    const data = await this.notificationsService.listMyNotifications(
      user.businessId,
      user.userId,
      query,
    );
    return { ok: true, data };
  }

  @Get('unread-count')
  @ApiOperation({ summary: 'Get unread notification count for current user' })
  @ApiResponse({ status: 200, description: 'Unread count returned' })
  async getUnreadCount(@CurrentUser() user: AuthenticatedUser) {
    const data = await this.notificationsService.getUnreadCount(
      user.businessId,
      user.userId,
    );
    return { ok: true, data };
  }

  @Post('read-all')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mark all unread notifications as read' })
  @ApiResponse({ status: 200, description: 'Notifications marked as read' })
  async markAllRead(@CurrentUser() user: AuthenticatedUser) {
    const data = await this.notificationsService.markAllRead(
      user.businessId,
      user.userId,
    );
    return { ok: true, data };
  }

  @Get('preferences')
  @ApiOperation({ summary: 'Get current user notification preferences' })
  @ApiResponse({ status: 200, description: 'User preferences returned' })
  async getMyPreferences(@CurrentUser() user: AuthenticatedUser) {
    const data = await this.notificationsService.getMyPreferences(
      user.businessId,
      user.userId,
    );
    return { ok: true, data };
  }

  @Patch('preferences')
  @ApiOperation({ summary: 'Update current user notification preferences' })
  @ApiBody({ type: UpdatePreferencesDto })
  @ApiResponse({ status: 200, description: 'User preferences updated' })
  async updateMyPreferences(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(UpdatePreferencesSchema))
    body: UpdatePreferencesInput,
  ) {
    const data = await this.notificationsService.updateMyPreferences(
      user.businessId,
      user.userId,
      body,
    );
    return { ok: true, data };
  }

  // ---------------------------------------------------------------------------
  // Templates (Manager / Admin)
  // ---------------------------------------------------------------------------

  @Get('templates')
  @UseGuards(NotificationsAdminGuard)
  @ApiOperation({ summary: 'List notification templates for the business' })
  @ApiResponse({ status: 200, description: 'Templates list returned' })
  @ApiResponse({ status: 403, description: 'Insufficient permissions' })
  async listTemplates(@CurrentUser() user: AuthenticatedUser) {
    const data = await this.notificationsService.listTemplates(user.businessId);
    return { ok: true, data };
  }

  @Post('templates')
  @UseGuards(NotificationsAdminGuard)
  @ApiOperation({ summary: 'Create a custom notification template' })
  @ApiBody({ type: CreateTemplateDto })
  @ApiResponse({ status: 201, description: 'Template created' })
  @ApiResponse({ status: 400, description: 'Invalid template variables or OTP rejected' })
  @ApiResponse({ status: 403, description: 'Insufficient permissions' })
  async createTemplate(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(CreateTemplateSchema))
    body: CreateTemplateInput,
  ) {
    const data = await this.notificationsService.createTemplate(
      user.businessId,
      user.userId,
      body,
    );
    return { ok: true, data };
  }

  @Patch('templates/:id')
  @UseGuards(NotificationsAdminGuard)
  @ApiOperation({ summary: 'Update an existing notification template' })
  @ApiParam({ name: 'id', description: 'Template ID' })
  @ApiBody({ type: UpdateTemplateDto })
  @ApiResponse({ status: 200, description: 'Template updated' })
  @ApiResponse({ status: 403, description: 'Insufficient permissions' })
  @ApiResponse({ status: 404, description: 'Template not found' })
  async updateTemplate(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdateTemplateSchema))
    body: UpdateTemplateInput,
  ) {
    const data = await this.notificationsService.updateTemplate(
      user.businessId,
      user.userId,
      id,
      body,
    );
    return { ok: true, data };
  }

  // ---------------------------------------------------------------------------
  // Transactional Outbox Monitoring & Manual Retry (Manager / Admin)
  // ---------------------------------------------------------------------------

  @Get('outbox')
  @UseGuards(NotificationsAdminGuard)
  @ApiOperation({ summary: 'List transactional notification outbox entries' })
  @ApiResponse({ status: 200, description: 'Outbox list and status summary returned' })
  @ApiResponse({ status: 403, description: 'Insufficient permissions' })
  async listOutbox(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(ListOutboxQuerySchema))
    query: ListOutboxQuery,
  ) {
    const data = await this.notificationsService.listOutbox(
      user.businessId,
      query,
    );
    return { ok: true, data };
  }

  @Post('outbox/process')
  @HttpCode(HttpStatus.OK)
  @UseGuards(NotificationsAdminGuard)
  @ApiOperation({ summary: 'Manually trigger processing of due outbox entries' })
  @ApiBody({ type: ProcessOutboxDto, required: false })
  @ApiResponse({ status: 200, description: 'Outbox batch processed' })
  @ApiResponse({ status: 403, description: 'Insufficient permissions' })
  async processOutbox(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(ProcessOutboxSchema))
    body: ProcessOutboxInput,
  ) {
    const data = await this.notificationsService.triggerProcessOutbox(
      user.businessId,
      body,
    );
    return { ok: true, data };
  }

  @Get('outbox/:id')
  @UseGuards(NotificationsAdminGuard)
  @ApiOperation({ summary: 'Get outbox entry details with full attempt logs' })
  @ApiParam({ name: 'id', description: 'Outbox entry ID' })
  @ApiResponse({ status: 200, description: 'Outbox entry details returned' })
  @ApiResponse({ status: 403, description: 'Insufficient permissions' })
  @ApiResponse({ status: 404, description: 'Outbox entry not found' })
  async getOutboxDetail(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const data = await this.notificationsService.getOutboxDetail(
      user.businessId,
      id,
    );
    return { ok: true, data };
  }

  @Post('outbox/:id/retry')
  @HttpCode(HttpStatus.OK)
  @UseGuards(NotificationsAdminGuard)
  @ApiOperation({ summary: 'Retry a FAILED or DEAD_LETTER outbox entry' })
  @ApiParam({ name: 'id', description: 'Outbox entry ID' })
  @ApiResponse({ status: 200, description: 'Outbox entry retried' })
  @ApiResponse({ status: 400, description: 'Entry is not in FAILED or DEAD_LETTER status' })
  @ApiResponse({ status: 403, description: 'Insufficient permissions' })
  @ApiResponse({ status: 404, description: 'Outbox entry not found' })
  async retryOutboxEntry(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const data = await this.notificationsService.retryOutboxEntry(
      user.businessId,
      user.userId,
      id,
    );
    return { ok: true, data };
  }

  // ---------------------------------------------------------------------------
  // Email Configuration & Test Send (Manager / Admin)
  // ---------------------------------------------------------------------------

  @Get('email-config')
  @UseGuards(NotificationsAdminGuard)
  @ApiOperation({ summary: 'Get free email provider configuration and health' })
  @ApiResponse({ status: 200, description: 'Email config returned (never exposes API keys)' })
  @ApiResponse({ status: 403, description: 'Insufficient permissions' })
  async getEmailConfig(@CurrentUser() user: AuthenticatedUser) {
    const data = await this.notificationsService.getEmailConfig(user.businessId);
    return { ok: true, data };
  }

  @Patch('email-config')
  @UseGuards(NotificationsAdminGuard)
  @ApiOperation({ summary: 'Update free email provider configuration' })
  @ApiBody({ type: UpdateEmailConfigDto })
  @ApiResponse({ status: 200, description: 'Email config updated' })
  @ApiResponse({ status: 403, description: 'Insufficient permissions' })
  async updateEmailConfig(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(UpdateEmailConfigSchema))
    body: UpdateEmailConfigInput,
  ) {
    const data = await this.notificationsService.updateEmailConfig(
      user.businessId,
      user.userId,
      body,
    );
    return { ok: true, data };
  }

  @Post('test')
  @HttpCode(HttpStatus.OK)
  @UseGuards(NotificationsAdminGuard)
  @ApiOperation({ summary: 'Send a test notification via in-app and/or email' })
  @ApiBody({ type: SendTestNotificationDto })
  @ApiResponse({ status: 200, description: 'Test notification enqueued and processed' })
  @ApiResponse({ status: 403, description: 'Insufficient permissions' })
  async sendTestNotification(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(SendTestNotificationSchema))
    body: SendTestNotificationInput,
  ) {
    const data = await this.notificationsService.sendTestNotification(
      user.businessId,
      user.userId,
      user.email,
      body,
    );
    return { ok: true, data };
  }

  // ---------------------------------------------------------------------------
  // Parameterized Notification Actions (placed after static routes)
  // ---------------------------------------------------------------------------

  @Patch(':id/read')
  @ApiOperation({ summary: 'Mark a notification as read or unread' })
  @ApiParam({ name: 'id', description: 'Notification ID' })
  @ApiBody({ type: MarkNotificationReadDto, required: false })
  @ApiResponse({ status: 200, description: 'Notification read state updated' })
  @ApiResponse({ status: 404, description: 'Notification not found' })
  async markRead(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(MarkNotificationReadSchema))
    body: MarkNotificationReadInput,
  ) {
    const data = await this.notificationsService.markRead(
      user.businessId,
      user.userId,
      id,
      body.isRead,
    );
    return { ok: true, data };
  }

  @Patch(':id/archive')
  @ApiOperation({ summary: 'Archive or unarchive a notification' })
  @ApiParam({ name: 'id', description: 'Notification ID' })
  @ApiBody({ type: ArchiveNotificationDto, required: false })
  @ApiResponse({ status: 200, description: 'Notification archive state updated' })
  @ApiResponse({ status: 404, description: 'Notification not found' })
  async archiveNotification(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(ArchiveNotificationSchema))
    body: ArchiveNotificationInput,
  ) {
    const data = await this.notificationsService.archiveNotification(
      user.businessId,
      user.userId,
      id,
      body.isArchived,
    );
    return { ok: true, data };
  }
}

import {
  Body,
  Controller,
  Get,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ZodSchema } from 'zod';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { BusinessScopeGuard } from '../identity-access/business-scope.guard';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../identity-access/current-user.decorator';
import { JwtAuthGuard } from '../identity-access/jwt-auth.guard';
import { CreditAgingRoleGuard } from './credit-aging.role-guard';
import {
  ReminderCandidatesQuery,
  ReminderCandidatesQuerySchema,
  ReminderHistoryQuery,
  ReminderHistoryQuerySchema,
  SendReminderDto,
  SendReminderInput,
  SendReminderSchema,
  UpdateReminderSettingsDto,
  UpdateReminderSettingsInput,
  UpdateReminderSettingsSchema,
} from './credit-aging.schemas';
import { RemindersService } from './reminders.service';

@ApiTags('Reminders')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, BusinessScopeGuard)
@Controller('api/reminders')
export class RemindersController {
  constructor(private readonly remindersService: RemindersService) {}

  @Get('settings')
  @ApiOperation({ summary: 'Get business payment reminder settings' })
  @ApiResponse({ status: 200, description: 'Reminder settings returned' })
  async getSettings(@CurrentUser() user: AuthenticatedUser) {
    const data = await this.remindersService.getSettings(user.businessId);
    return { ok: true, data };
  }

  @Patch('settings')
  @UseGuards(CreditAgingRoleGuard)
  @ApiOperation({ summary: 'Update business payment reminder settings' })
  @ApiBody({ type: UpdateReminderSettingsDto })
  @ApiResponse({ status: 200, description: 'Reminder settings updated' })
  @ApiResponse({ status: 403, description: 'Insufficient permissions' })
  async updateSettings(
    @CurrentUser() user: AuthenticatedUser,
    @Body(
      new ZodValidationPipe(
        UpdateReminderSettingsSchema as unknown as ZodSchema<UpdateReminderSettingsInput>,
      ),
    )
    body: UpdateReminderSettingsInput,
  ) {
    const data = await this.remindersService.updateSettings(
      user.businessId,
      user.userId,
      body,
    );
    return { ok: true, data };
  }

  @Get('candidates')
  @ApiOperation({
    summary: 'List upcoming and overdue invoices eligible for payment reminders',
  })
  @ApiResponse({ status: 200, description: 'Reminder candidates returned' })
  async getCandidates(
    @CurrentUser() user: AuthenticatedUser,
    @Query(
      new ZodValidationPipe(
        ReminderCandidatesQuerySchema as unknown as ZodSchema<ReminderCandidatesQuery>,
      ),
    )
    query: ReminderCandidatesQuery,
  ) {
    const data = await this.remindersService.getCandidates(
      user.businessId,
      query,
    );
    return { ok: true, data };
  }

  @Post('send')
  @UseGuards(CreditAgingRoleGuard)
  @ApiOperation({
    summary: 'Record or send a payment reminder for an invoice and period',
  })
  @ApiBody({ type: SendReminderDto })
  @ApiResponse({ status: 201, description: 'Reminder recorded' })
  @ApiResponse({ status: 403, description: 'Insufficient permissions' })
  @ApiResponse({ status: 404, description: 'Customer or invoice not found' })
  @ApiResponse({
    status: 409,
    description: 'Duplicate reminder for invoice and period',
  })
  async sendReminder(
    @CurrentUser() user: AuthenticatedUser,
    @Body(
      new ZodValidationPipe(
        SendReminderSchema as unknown as ZodSchema<SendReminderInput>,
      ),
    )
    body: SendReminderInput,
  ) {
    const data = await this.remindersService.sendReminder(
      user.businessId,
      user.userId,
      body,
    );
    return { ok: true, data };
  }

  @Get('history')
  @ApiOperation({ summary: 'List recorded payment reminder history' })
  @ApiResponse({ status: 200, description: 'Reminder history returned' })
  async getHistory(
    @CurrentUser() user: AuthenticatedUser,
    @Query(
      new ZodValidationPipe(
        ReminderHistoryQuerySchema as unknown as ZodSchema<ReminderHistoryQuery>,
      ),
    )
    query: ReminderHistoryQuery,
  ) {
    const data = await this.remindersService.getHistory(user.businessId, query);
    return { ok: true, data };
  }
}

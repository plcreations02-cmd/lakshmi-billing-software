import {
  Body,
  Controller,
  Get,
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
  CheckCustomerCreditDto,
  CheckCustomerCreditInput,
  CheckCustomerCreditSchema,
  ListCreditCustomersQuery,
  ListCreditCustomersQuerySchema,
  UpdateCreditSettingsDto,
  UpdateCreditSettingsInput,
  UpdateCreditSettingsSchema,
  UpdateCustomerCreditDto,
  UpdateCustomerCreditInput,
  UpdateCustomerCreditSchema,
} from './credit-aging.schemas';
import { CreditService } from './credit.service';

@ApiTags('Credit')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, BusinessScopeGuard)
@Controller('api/credit')
export class CreditController {
  constructor(private readonly creditService: CreditService) {}

  @Get('settings')
  @ApiOperation({ summary: 'Get business default credit settings' })
  @ApiResponse({ status: 200, description: 'Credit settings returned' })
  async getSettings(@CurrentUser() user: AuthenticatedUser) {
    const data = await this.creditService.getSettings(user.businessId);
    return { ok: true, data };
  }

  @Patch('settings')
  @UseGuards(CreditAgingRoleGuard)
  @ApiOperation({ summary: 'Update business default credit settings' })
  @ApiBody({ type: UpdateCreditSettingsDto })
  @ApiResponse({ status: 200, description: 'Credit settings updated' })
  @ApiResponse({ status: 403, description: 'Insufficient permissions' })
  async updateSettings(
    @CurrentUser() user: AuthenticatedUser,
    @Body(
      new ZodValidationPipe(
        UpdateCreditSettingsSchema as unknown as ZodSchema<UpdateCreditSettingsInput>,
      ),
    )
    body: UpdateCreditSettingsInput,
  ) {
    const data = await this.creditService.updateSettings(
      user.businessId,
      user.userId,
      body,
    );
    return { ok: true, data };
  }

  @Get('customers')
  @ApiOperation({
    summary: 'List customers with credit limits, exposure, and status summary',
  })
  @ApiResponse({ status: 200, description: 'Customer credit list returned' })
  async listCustomers(
    @CurrentUser() user: AuthenticatedUser,
    @Query(
      new ZodValidationPipe(
        ListCreditCustomersQuerySchema as unknown as ZodSchema<ListCreditCustomersQuery>,
      ),
    )
    query: ListCreditCustomersQuery,
  ) {
    const data = await this.creditService.listCustomers(user.businessId, query);
    return { ok: true, data };
  }

  @Get('customers/:partyId')
  @ApiOperation({
    summary: 'Get customer credit profile and full exposure breakdown',
  })
  @ApiParam({ name: 'partyId', description: 'Customer party ID' })
  @ApiResponse({ status: 200, description: 'Customer credit details returned' })
  @ApiResponse({ status: 404, description: 'Customer not found' })
  async getCustomerCredit(
    @CurrentUser() user: AuthenticatedUser,
    @Param('partyId') partyId: string,
  ) {
    const data = await this.creditService.getCustomerCredit(
      user.businessId,
      partyId,
    );
    return { ok: true, data };
  }

  @Patch('customers/:partyId')
  @UseGuards(CreditAgingRoleGuard)
  @ApiOperation({ summary: 'Update customer credit limit and controls' })
  @ApiParam({ name: 'partyId', description: 'Customer party ID' })
  @ApiBody({ type: UpdateCustomerCreditDto })
  @ApiResponse({ status: 200, description: 'Customer credit updated' })
  @ApiResponse({ status: 403, description: 'Insufficient permissions' })
  @ApiResponse({ status: 404, description: 'Customer not found' })
  async updateCustomerCredit(
    @CurrentUser() user: AuthenticatedUser,
    @Param('partyId') partyId: string,
    @Body(
      new ZodValidationPipe(
        UpdateCustomerCreditSchema as unknown as ZodSchema<UpdateCustomerCreditInput>,
      ),
    )
    body: UpdateCustomerCreditInput,
  ) {
    const data = await this.creditService.updateCustomerCredit(
      user.businessId,
      user.userId,
      partyId,
      body,
    );
    return { ok: true, data };
  }

  @Post('customers/:partyId/check')
  @ApiOperation({
    summary: 'Check whether a new credit amount is allowed for a customer',
  })
  @ApiParam({ name: 'partyId', description: 'Customer party ID' })
  @ApiBody({ type: CheckCustomerCreditDto })
  @ApiResponse({ status: 200, description: 'Credit check result returned' })
  @ApiResponse({ status: 404, description: 'Customer not found' })
  async checkCustomerCredit(
    @CurrentUser() user: AuthenticatedUser,
    @Param('partyId') partyId: string,
    @Body(
      new ZodValidationPipe(
        CheckCustomerCreditSchema as unknown as ZodSchema<CheckCustomerCreditInput>,
      ),
    )
    body: CheckCustomerCreditInput,
  ) {
    const data = await this.creditService.checkCustomerCredit(
      user.businessId,
      user,
      partyId,
      body,
    );
    return { ok: true, data };
  }
}

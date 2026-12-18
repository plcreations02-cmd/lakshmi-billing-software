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
import { LoyaltyService } from './loyalty.service';
import { PdlRoleGuard } from './pdl.role-guard';
import {
  AdjustLoyaltyPointsDto,
  AdjustLoyaltyPointsInput,
  AdjustLoyaltyPointsSchema,
  ListLoyaltyCustomersQuery,
  ListLoyaltyCustomersQuerySchema,
  ListLoyaltyTransactionsQuery,
  ListLoyaltyTransactionsQuerySchema,
  UpdateLoyaltySettingDto,
  UpdateLoyaltySettingInput,
  UpdateLoyaltySettingSchema,
} from './pdl.schemas';

@ApiTags('Loyalty')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, BusinessScopeGuard)
@Controller('api/loyalty')
export class LoyaltyController {
  constructor(private readonly loyaltyService: LoyaltyService) {}

  @Get('settings')
  @ApiOperation({ summary: 'Get loyalty program settings' })
  @ApiResponse({ status: 200, description: 'Loyalty settings returned' })
  async getSettings(@CurrentUser() user: AuthenticatedUser) {
    const data = await this.loyaltyService.getSettings(user.businessId);
    return { ok: true, data };
  }

  @Patch('settings')
  @UseGuards(PdlRoleGuard)
  @ApiOperation({ summary: 'Update loyalty program settings' })
  @ApiBody({ type: UpdateLoyaltySettingDto })
  @ApiResponse({ status: 200, description: 'Loyalty settings updated' })
  async updateSettings(
    @CurrentUser() user: AuthenticatedUser,
    @Body(
      new ZodValidationPipe(
        UpdateLoyaltySettingSchema as unknown as ZodSchema<UpdateLoyaltySettingInput>,
      ),
    )
    body: UpdateLoyaltySettingInput,
  ) {
    const data = await this.loyaltyService.updateSettings(
      user.businessId,
      user.userId,
      body,
    );
    return { ok: true, data };
  }

  @Get('customers')
  @ApiOperation({ summary: 'List customers with loyalty points balances' })
  @ApiResponse({ status: 200, description: 'Customers loyalty list returned' })
  async listCustomers(
    @CurrentUser() user: AuthenticatedUser,
    @Query(
      new ZodValidationPipe(
        ListLoyaltyCustomersQuerySchema as unknown as ZodSchema<ListLoyaltyCustomersQuery>,
      ),
    )
    query: ListLoyaltyCustomersQuery,
  ) {
    const data = await this.loyaltyService.listCustomers(user.businessId, query);
    return { ok: true, data };
  }

  @Get('customers/:partyId')
  @ApiOperation({ summary: 'Get customer loyalty balance and ledger' })
  @ApiResponse({ status: 200, description: 'Customer loyalty detail returned' })
  async getCustomerLoyalty(
    @CurrentUser() user: AuthenticatedUser,
    @Param('partyId') partyId: string,
  ) {
    const data = await this.loyaltyService.getCustomerLoyalty(
      user.businessId,
      partyId,
    );
    return { ok: true, data };
  }

  @Get('transactions')
  @ApiOperation({ summary: 'List loyalty point transactions' })
  @ApiResponse({ status: 200, description: 'Loyalty transactions returned' })
  async listTransactions(
    @CurrentUser() user: AuthenticatedUser,
    @Query(
      new ZodValidationPipe(
        ListLoyaltyTransactionsQuerySchema as unknown as ZodSchema<ListLoyaltyTransactionsQuery>,
      ),
    )
    query: ListLoyaltyTransactionsQuery,
  ) {
    const data = await this.loyaltyService.listTransactions(
      user.businessId,
      query,
    );
    return { ok: true, data };
  }

  @Post('customers/:partyId/adjust')
  @UseGuards(PdlRoleGuard)
  @ApiOperation({ summary: 'Manually adjust customer loyalty points' })
  @ApiBody({ type: AdjustLoyaltyPointsDto })
  @ApiResponse({ status: 201, description: 'Loyalty points adjusted' })
  async adjustCustomerPoints(
    @CurrentUser() user: AuthenticatedUser,
    @Param('partyId') partyId: string,
    @Body(
      new ZodValidationPipe(
        AdjustLoyaltyPointsSchema as unknown as ZodSchema<AdjustLoyaltyPointsInput>,
      ),
    )
    body: AdjustLoyaltyPointsInput,
  ) {
    const data = await this.loyaltyService.adjustCustomerPoints(
      user.businessId,
      user.userId,
      partyId,
      body,
    );
    return { ok: true, data };
  }

  @Get('reports/summary')
  @ApiOperation({
    summary: 'Get summary report for pricing tiers, discounts, and loyalty',
  })
  @ApiResponse({ status: 200, description: 'Summary report returned' })
  async getSummaryReport(@CurrentUser() user: AuthenticatedUser) {
    const data = await this.loyaltyService.getSummaryReport(user.businessId);
    return { ok: true, data };
  }
}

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
import { DiscountsService } from './discounts.service';
import { PdlRoleGuard } from './pdl.role-guard';
import {
  CreateDiscountRuleDto,
  CreateDiscountRuleInput,
  CreateDiscountRuleSchema,
  EvaluateDiscountDto,
  EvaluateDiscountInput,
  EvaluateDiscountSchema,
  ListDiscountRulesQuery,
  ListDiscountRulesQuerySchema,
  UpdateBusinessDiscountSettingDto,
  UpdateBusinessDiscountSettingInput,
  UpdateBusinessDiscountSettingSchema,
  UpdateDiscountRuleDto,
  UpdateDiscountRuleInput,
  UpdateDiscountRuleSchema,
} from './pdl.schemas';

@ApiTags('Discounts')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, BusinessScopeGuard)
@Controller('api/discounts')
export class DiscountsController {
  constructor(private readonly discountsService: DiscountsService) {}

  @Get('settings')
  @ApiOperation({ summary: 'Get business discount settings' })
  @ApiResponse({ status: 200, description: 'Discount settings returned' })
  async getSettings(@CurrentUser() user: AuthenticatedUser) {
    const data = await this.discountsService.getSettings(user.businessId);
    return { ok: true, data };
  }

  @Patch('settings')
  @UseGuards(PdlRoleGuard)
  @ApiOperation({ summary: 'Update business discount settings' })
  @ApiBody({ type: UpdateBusinessDiscountSettingDto })
  @ApiResponse({ status: 200, description: 'Discount settings updated' })
  async updateSettings(
    @CurrentUser() user: AuthenticatedUser,
    @Body(
      new ZodValidationPipe(
        UpdateBusinessDiscountSettingSchema as unknown as ZodSchema<UpdateBusinessDiscountSettingInput>,
      ),
    )
    body: UpdateBusinessDiscountSettingInput,
  ) {
    const data = await this.discountsService.updateSettings(
      user.businessId,
      user.userId,
      body,
    );
    return { ok: true, data };
  }

  @Get('rules')
  @ApiOperation({ summary: 'List discount rules' })
  @ApiResponse({ status: 200, description: 'Discount rules returned' })
  async listRules(
    @CurrentUser() user: AuthenticatedUser,
    @Query(
      new ZodValidationPipe(
        ListDiscountRulesQuerySchema as unknown as ZodSchema<ListDiscountRulesQuery>,
      ),
    )
    query: ListDiscountRulesQuery,
  ) {
    const data = await this.discountsService.listRules(user.businessId, query);
    return { ok: true, data };
  }

  @Post('rules')
  @UseGuards(PdlRoleGuard)
  @ApiOperation({ summary: 'Create a discount rule' })
  @ApiBody({ type: CreateDiscountRuleDto })
  @ApiResponse({ status: 201, description: 'Discount rule created' })
  async createRule(
    @CurrentUser() user: AuthenticatedUser,
    @Body(
      new ZodValidationPipe(
        CreateDiscountRuleSchema as unknown as ZodSchema<CreateDiscountRuleInput>,
      ),
    )
    body: CreateDiscountRuleInput,
  ) {
    const data = await this.discountsService.createRule(
      user.businessId,
      user.userId,
      body,
    );
    return { ok: true, data };
  }

  @Patch('rules/:id')
  @UseGuards(PdlRoleGuard)
  @ApiOperation({ summary: 'Update a discount rule' })
  @ApiBody({ type: UpdateDiscountRuleDto })
  @ApiResponse({ status: 200, description: 'Discount rule updated' })
  async updateRule(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(
      new ZodValidationPipe(
        UpdateDiscountRuleSchema as unknown as ZodSchema<UpdateDiscountRuleInput>,
      ),
    )
    body: UpdateDiscountRuleInput,
  ) {
    const data = await this.discountsService.updateRule(
      user.businessId,
      user.userId,
      id,
      body,
    );
    return { ok: true, data };
  }

  @Post('rules/:id/activate')
  @UseGuards(PdlRoleGuard)
  @ApiOperation({ summary: 'Activate a discount rule' })
  @ApiResponse({ status: 200, description: 'Discount rule activated' })
  async activateRule(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const data = await this.discountsService.setRuleActive(
      user.businessId,
      user.userId,
      id,
      true,
    );
    return { ok: true, data };
  }

  @Post('rules/:id/deactivate')
  @UseGuards(PdlRoleGuard)
  @ApiOperation({ summary: 'Deactivate a discount rule' })
  @ApiResponse({ status: 200, description: 'Discount rule deactivated' })
  async deactivateRule(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const data = await this.discountsService.setRuleActive(
      user.businessId,
      user.userId,
      id,
      false,
    );
    return { ok: true, data };
  }

  @Post('evaluate')
  @ApiOperation({ summary: 'Evaluate discount eligibility, precedence, and limits' })
  @ApiBody({ type: EvaluateDiscountDto })
  @ApiResponse({ status: 200, description: 'Discount evaluation returned' })
  async evaluate(
    @CurrentUser() user: AuthenticatedUser,
    @Body(
      new ZodValidationPipe(
        EvaluateDiscountSchema as unknown as ZodSchema<EvaluateDiscountInput>,
      ),
    )
    body: EvaluateDiscountInput,
  ) {
    const data = await this.discountsService.evaluateDiscount(
      user.businessId,
      user,
      body,
    );
    return { ok: true, data };
  }
}

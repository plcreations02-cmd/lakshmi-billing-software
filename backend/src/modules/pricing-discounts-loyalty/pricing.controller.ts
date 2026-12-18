import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Put,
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
import { PdlRoleGuard } from './pdl.role-guard';
import {
  AssignCustomerTierDto,
  AssignCustomerTierInput,
  AssignCustomerTierSchema,
  CreatePricingTierDto,
  CreatePricingTierInput,
  CreatePricingTierSchema,
  ResolvePricingDto,
  ResolvePricingSchema,
  ResolvePricingInput,
  UpdatePricingTierDto,
  UpdatePricingTierInput,
  UpdatePricingTierSchema,
  UpsertCustomerProductPricesDto,
  UpsertCustomerProductPricesInput,
  UpsertCustomerProductPricesSchema,
  UpsertTierProductPricesDto,
  UpsertTierProductPricesInput,
  UpsertTierProductPricesSchema,
} from './pdl.schemas';
import { PricingService } from './pricing.service';

@ApiTags('Pricing')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, BusinessScopeGuard)
@Controller('api/pricing')
export class PricingController {
  constructor(private readonly pricingService: PricingService) {}

  @Get('tiers')
  @ApiOperation({ summary: 'List all pricing tiers for the business' })
  @ApiResponse({ status: 200, description: 'Pricing tiers returned' })
  async listTiers(@CurrentUser() user: AuthenticatedUser) {
    const data = await this.pricingService.listTiers(user.businessId);
    return { ok: true, data };
  }

  @Post('tiers')
  @UseGuards(PdlRoleGuard)
  @ApiOperation({ summary: 'Create a pricing tier' })
  @ApiBody({ type: CreatePricingTierDto })
  @ApiResponse({ status: 201, description: 'Pricing tier created' })
  async createTier(
    @CurrentUser() user: AuthenticatedUser,
    @Body(
      new ZodValidationPipe(
        CreatePricingTierSchema as unknown as ZodSchema<CreatePricingTierInput>,
      ),
    )
    body: CreatePricingTierInput,
  ) {
    const data = await this.pricingService.createTier(
      user.businessId,
      user.userId,
      body,
    );
    return { ok: true, data };
  }

  @Get('tiers/:id')
  @ApiOperation({ summary: 'Get pricing tier details with product overrides' })
  @ApiResponse({ status: 200, description: 'Pricing tier returned' })
  async getTier(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const data = await this.pricingService.getTier(user.businessId, id);
    return { ok: true, data };
  }

  @Patch('tiers/:id')
  @UseGuards(PdlRoleGuard)
  @ApiOperation({ summary: 'Update a pricing tier' })
  @ApiBody({ type: UpdatePricingTierDto })
  @ApiResponse({ status: 200, description: 'Pricing tier updated' })
  async updateTier(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(
      new ZodValidationPipe(
        UpdatePricingTierSchema as unknown as ZodSchema<UpdatePricingTierInput>,
      ),
    )
    body: UpdatePricingTierInput,
  ) {
    const data = await this.pricingService.updateTier(
      user.businessId,
      user.userId,
      id,
      body,
    );
    return { ok: true, data };
  }

  @Post('tiers/:id/activate')
  @UseGuards(PdlRoleGuard)
  @ApiOperation({ summary: 'Activate a pricing tier' })
  @ApiResponse({ status: 200, description: 'Pricing tier activated' })
  async activateTier(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const data = await this.pricingService.setTierActive(
      user.businessId,
      user.userId,
      id,
      true,
    );
    return { ok: true, data };
  }

  @Post('tiers/:id/deactivate')
  @UseGuards(PdlRoleGuard)
  @ApiOperation({ summary: 'Deactivate a pricing tier' })
  @ApiResponse({ status: 200, description: 'Pricing tier deactivated' })
  async deactivateTier(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const data = await this.pricingService.setTierActive(
      user.businessId,
      user.userId,
      id,
      false,
    );
    return { ok: true, data };
  }

  @Put('tiers/:id/products')
  @UseGuards(PdlRoleGuard)
  @ApiOperation({ summary: 'Upsert product prices for a pricing tier' })
  @ApiBody({ type: UpsertTierProductPricesDto })
  @ApiResponse({ status: 200, description: 'Tier product prices updated' })
  async upsertTierProducts(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(
      new ZodValidationPipe(
        UpsertTierProductPricesSchema as unknown as ZodSchema<UpsertTierProductPricesInput>,
      ),
    )
    body: UpsertTierProductPricesInput,
  ) {
    const data = await this.pricingService.upsertTierProductPrices(
      user.businessId,
      user.userId,
      id,
      body,
    );
    return { ok: true, data };
  }

  @Post('customers/:partyId/tier')
  @UseGuards(PdlRoleGuard)
  @ApiOperation({ summary: 'Assign or clear a pricing tier for a customer' })
  @ApiBody({ type: AssignCustomerTierDto })
  @ApiResponse({ status: 200, description: 'Customer pricing tier updated' })
  async assignCustomerTier(
    @CurrentUser() user: AuthenticatedUser,
    @Param('partyId') partyId: string,
    @Body(
      new ZodValidationPipe(
        AssignCustomerTierSchema as unknown as ZodSchema<AssignCustomerTierInput>,
      ),
    )
    body: AssignCustomerTierInput,
  ) {
    const data = await this.pricingService.assignCustomerTier(
      user.businessId,
      user.userId,
      partyId,
      body,
    );
    return { ok: true, data };
  }

  @Put('customers/:partyId/products')
  @UseGuards(PdlRoleGuard)
  @ApiOperation({ summary: 'Upsert customer-specific product prices' })
  @ApiBody({ type: UpsertCustomerProductPricesDto })
  @ApiResponse({ status: 200, description: 'Customer product prices updated' })
  async upsertCustomerProducts(
    @CurrentUser() user: AuthenticatedUser,
    @Param('partyId') partyId: string,
    @Body(
      new ZodValidationPipe(
        UpsertCustomerProductPricesSchema as unknown as ZodSchema<UpsertCustomerProductPricesInput>,
      ),
    )
    body: UpsertCustomerProductPricesInput,
  ) {
    const data = await this.pricingService.upsertCustomerProductPrices(
      user.businessId,
      user.userId,
      partyId,
      body,
    );
    return { ok: true, data };
  }

  @Post('resolve')
  @ApiOperation({
    summary: 'Resolve authoritative effective prices for a customer and products',
  })
  @ApiBody({ type: ResolvePricingDto })
  @ApiResponse({ status: 200, description: 'Resolved prices returned' })
  async resolvePrices(
    @CurrentUser() user: AuthenticatedUser,
    @Body(
      new ZodValidationPipe(
        ResolvePricingSchema as unknown as ZodSchema<ResolvePricingInput>,
      ),
    )
    body: ResolvePricingInput,
  ) {
    const data = await this.pricingService.resolvePrices(user.businessId, body);
    return { ok: true, data };
  }
}

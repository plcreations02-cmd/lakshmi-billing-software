import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiHeader,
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
import { PurchaseReturnApprovalGuard } from './purchase-return-approval.guard';
import {
  ApplySupplierCreditDto,
  ApplySupplierCreditInput,
  ApplySupplierCreditSchema,
  CancelPurchaseReturnDto,
  CancelPurchaseReturnInput,
  CancelPurchaseReturnSchema,
  CreatePurchaseReturnDto,
  CreatePurchaseReturnInput,
  CreatePurchaseReturnSchema,
  ListPurchaseReturnsQuery,
  ListPurchaseReturnsQuerySchema,
  PurchaseReturnSummaryQuery,
  PurchaseReturnSummaryQuerySchema,
  UpdatePurchaseReturnDto,
  UpdatePurchaseReturnInput,
  UpdatePurchaseReturnSchema,
} from './purchase-returns.schemas';
import { PurchaseReturnsService } from './purchase-returns.service';

@ApiTags('Purchase Returns')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, BusinessScopeGuard)
@Controller('api/purchases/returns')
export class PurchaseReturnsController {
  constructor(
    private readonly purchaseReturnsService: PurchaseReturnsService,
  ) {}

  @Get('summary')
  @ApiOperation({
    summary:
      'Get purchase returns KPI summary, refund vs credit split, remaining credit, deducted vs damaged quantities, and reason breakdown',
  })
  @ApiResponse({ status: 200, description: 'Purchase returns summary returned' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({
    status: 403,
    description: 'Access denied for target business or branch',
  })
  async getSummary(
    @CurrentUser() user: AuthenticatedUser,
    @Query(
      new ZodValidationPipe(
        PurchaseReturnSummaryQuerySchema as unknown as ZodSchema<PurchaseReturnSummaryQuery>,
      ),
    )
    query: PurchaseReturnSummaryQuery,
  ) {
    const data = await this.purchaseReturnsService.getSummary(
      user.businessId,
      query,
    );
    return { ok: true, data };
  }

  @Post()
  @ApiOperation({
    summary:
      'Create a purchase return / debit note against an existing purchase bill (optionally auto-approving if permitted)',
  })
  @ApiHeader({
    name: 'idempotency-key',
    required: false,
    description:
      'Optional idempotency key to prevent duplicate purchase return creation',
  })
  @ApiBody({ type: CreatePurchaseReturnDto })
  @ApiResponse({
    status: 201,
    description: 'Purchase return created successfully',
  })
  @ApiResponse({
    status: 400,
    description:
      'Validation failed, cancelled purchase bill, or return quantity exceeds remaining returnable quantity',
  })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({
    status: 403,
    description:
      'Access denied for target business/warehouse or insufficient permissions for autoApprove',
  })
  @ApiResponse({ status: 404, description: 'Original purchase bill not found' })
  @ApiResponse({
    status: 409,
    description: 'Idempotency key reused with a different payload',
  })
  async createReturn(
    @CurrentUser() user: AuthenticatedUser,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body(
      new ZodValidationPipe(
        CreatePurchaseReturnSchema as unknown as ZodSchema<CreatePurchaseReturnInput>,
      ),
    )
    body: CreatePurchaseReturnInput,
  ) {
    const data = await this.purchaseReturnsService.createReturn(
      user.businessId,
      user,
      body,
      idempotencyKey,
    );
    return { ok: true, data };
  }

  @Get()
  @ApiOperation({
    summary: 'List purchase returns with search, filters, and pagination',
  })
  @ApiResponse({ status: 200, description: 'Purchase returns list returned' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({
    status: 403,
    description: 'Access denied for target business or branch',
  })
  async listReturns(
    @CurrentUser() user: AuthenticatedUser,
    @Query(
      new ZodValidationPipe(
        ListPurchaseReturnsQuerySchema as unknown as ZodSchema<ListPurchaseReturnsQuery>,
      ),
    )
    query: ListPurchaseReturnsQuery,
  ) {
    const data = await this.purchaseReturnsService.listReturns(
      user.businessId,
      query,
    );
    return { ok: true, data };
  }

  @Get(':id')
  @ApiOperation({
    summary:
      'Get full purchase return / debit note details including items, GST split, credit applications, inventory movements, and audit logs',
  })
  @ApiParam({ name: 'id', description: 'Purchase Return ID' })
  @ApiResponse({ status: 200, description: 'Purchase return details returned' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 404, description: 'Purchase return not found' })
  async getReturn(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const data = await this.purchaseReturnsService.getReturn(
      user.businessId,
      id,
    );
    return { ok: true, data };
  }

  @Patch(':id')
  @ApiOperation({
    summary:
      'Update reason, notes, or settlement preferences on a pending purchase return',
  })
  @ApiParam({ name: 'id', description: 'Purchase Return ID' })
  @ApiBody({ type: UpdatePurchaseReturnDto })
  @ApiResponse({
    status: 200,
    description: 'Purchase return updated successfully',
  })
  @ApiResponse({
    status: 400,
    description: 'Validation failed or purchase return is not pending',
  })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 404, description: 'Purchase return not found' })
  async updateReturn(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(
      new ZodValidationPipe(
        UpdatePurchaseReturnSchema as unknown as ZodSchema<UpdatePurchaseReturnInput>,
      ),
    )
    body: UpdatePurchaseReturnInput,
  ) {
    const data = await this.purchaseReturnsService.updateReturn(
      user.businessId,
      user.userId,
      id,
      body,
    );
    return { ok: true, data };
  }

  @Post(':id/approve')
  @UseGuards(PurchaseReturnApprovalGuard)
  @ApiOperation({
    summary:
      'Approve a pending purchase return, deduct saleable items from warehouse, record damaged movements, and record supplier refund or credit',
  })
  @ApiParam({ name: 'id', description: 'Purchase Return ID' })
  @ApiResponse({
    status: 201,
    description: 'Purchase return approved successfully',
  })
  @ApiResponse({
    status: 400,
    description:
      'Purchase return is cancelled, missing refundMode, or insufficient warehouse stock',
  })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({
    status: 403,
    description: 'Insufficient permissions to approve purchase returns',
  })
  @ApiResponse({ status: 404, description: 'Purchase return not found' })
  @ApiResponse({
    status: 409,
    description: 'Purchase return is already approved',
  })
  async approveReturn(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const data = await this.purchaseReturnsService.approveReturn(
      user.businessId,
      user,
      id,
    );
    return { ok: true, data };
  }

  @Post(':id/cancel')
  @UseGuards(PurchaseReturnApprovalGuard)
  @ApiOperation({
    summary:
      'Cancel a purchase return and reverse inventory and settlement effects if previously approved',
  })
  @ApiParam({ name: 'id', description: 'Purchase Return ID' })
  @ApiBody({ type: CancelPurchaseReturnDto })
  @ApiResponse({
    status: 201,
    description: 'Purchase return cancelled successfully',
  })
  @ApiResponse({
    status: 400,
    description:
      'Validation failed or supplier credit has already been applied to purchase bills',
  })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({
    status: 403,
    description: 'Insufficient permissions to cancel purchase returns',
  })
  @ApiResponse({ status: 404, description: 'Purchase return not found' })
  @ApiResponse({
    status: 409,
    description: 'Purchase return is already cancelled',
  })
  async cancelReturn(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(
      new ZodValidationPipe(
        CancelPurchaseReturnSchema as unknown as ZodSchema<CancelPurchaseReturnInput>,
      ),
    )
    body: CancelPurchaseReturnInput,
  ) {
    const data = await this.purchaseReturnsService.cancelReturn(
      user.businessId,
      user,
      id,
      body,
    );
    return { ok: true, data };
  }

  @Post(':id/apply-credit')
  @UseGuards(PurchaseReturnApprovalGuard)
  @ApiOperation({
    summary:
      'Apply remaining supplier credit from an approved debit note against a supplier purchase bill',
  })
  @ApiParam({ name: 'id', description: 'Purchase Return ID' })
  @ApiBody({ type: ApplySupplierCreditDto })
  @ApiResponse({
    status: 201,
    description: 'Supplier credit applied successfully',
  })
  @ApiResponse({
    status: 400,
    description:
      'Invalid state, supplier mismatch, or amount exceeds remaining credit or bill outstanding balance',
  })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({
    status: 403,
    description: 'Insufficient permissions to apply supplier credit',
  })
  @ApiResponse({
    status: 404,
    description: 'Purchase return or target purchase bill not found',
  })
  async applySupplierCredit(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(
      new ZodValidationPipe(
        ApplySupplierCreditSchema as unknown as ZodSchema<ApplySupplierCreditInput>,
      ),
    )
    body: ApplySupplierCreditInput,
  ) {
    const data = await this.purchaseReturnsService.applySupplierCredit(
      user.businessId,
      user,
      id,
      body,
    );
    return { ok: true, data };
  }
}

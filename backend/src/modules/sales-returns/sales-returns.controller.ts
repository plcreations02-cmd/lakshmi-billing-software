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
import { SalesReturnApprovalGuard } from './sales-return-approval.guard';
import {
  CancelSalesReturnDto,
  CancelSalesReturnInput,
  CancelSalesReturnSchema,
  CreateSalesReturnDto,
  CreateSalesReturnInput,
  CreateSalesReturnSchema,
  ListSalesReturnsQuery,
  ListSalesReturnsQuerySchema,
  SalesReturnSummaryQuery,
  SalesReturnSummaryQuerySchema,
  UpdateSalesReturnDto,
  UpdateSalesReturnInput,
  UpdateSalesReturnSchema,
} from './sales-returns.schemas';
import { SalesReturnsService } from './sales-returns.service';

@ApiTags('Sales Returns')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, BusinessScopeGuard)
@Controller('api/sales/returns')
export class SalesReturnsController {
  constructor(private readonly salesReturnsService: SalesReturnsService) {}

  @Get('summary')
  @ApiOperation({
    summary:
      'Get sales returns KPI summary, refund vs credit split, restocked vs damaged quantities, and reason breakdown',
  })
  @ApiResponse({ status: 200, description: 'Sales returns summary returned' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({
    status: 403,
    description: 'Access denied for target business or branch',
  })
  async getSummary(
    @CurrentUser() user: AuthenticatedUser,
    @Query(
      new ZodValidationPipe(
        SalesReturnSummaryQuerySchema as unknown as ZodSchema<SalesReturnSummaryQuery>,
      ),
    )
    query: SalesReturnSummaryQuery,
  ) {
    const data = await this.salesReturnsService.getSummary(
      user.businessId,
      query,
    );
    return { ok: true, data };
  }

  @Post()
  @ApiOperation({
    summary:
      'Create a sales return / credit note against an existing sales invoice (optionally auto-approving if permitted)',
  })
  @ApiHeader({
    name: 'idempotency-key',
    required: false,
    description:
      'Optional idempotency key to prevent duplicate sales return creation',
  })
  @ApiBody({ type: CreateSalesReturnDto })
  @ApiResponse({
    status: 201,
    description: 'Sales return created successfully',
  })
  @ApiResponse({
    status: 400,
    description:
      'Validation failed, cancelled invoice, or return quantity exceeds remaining returnable quantity',
  })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({
    status: 403,
    description:
      'Access denied for target business/warehouse or insufficient permissions for autoApprove',
  })
  @ApiResponse({ status: 404, description: 'Original sales invoice not found' })
  @ApiResponse({
    status: 409,
    description: 'Idempotency key reused with a different payload',
  })
  async createReturn(
    @CurrentUser() user: AuthenticatedUser,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body(
      new ZodValidationPipe(
        CreateSalesReturnSchema as unknown as ZodSchema<CreateSalesReturnInput>,
      ),
    )
    body: CreateSalesReturnInput,
  ) {
    const data = await this.salesReturnsService.createReturn(
      user.businessId,
      user,
      body,
      idempotencyKey,
    );
    return { ok: true, data };
  }

  @Get()
  @ApiOperation({
    summary: 'List sales returns with search, filters, and pagination',
  })
  @ApiResponse({ status: 200, description: 'Sales returns list returned' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({
    status: 403,
    description: 'Access denied for target business or branch',
  })
  async listReturns(
    @CurrentUser() user: AuthenticatedUser,
    @Query(
      new ZodValidationPipe(
        ListSalesReturnsQuerySchema as unknown as ZodSchema<ListSalesReturnsQuery>,
      ),
    )
    query: ListSalesReturnsQuery,
  ) {
    const data = await this.salesReturnsService.listReturns(
      user.businessId,
      query,
    );
    return { ok: true, data };
  }

  @Get(':id')
  @ApiOperation({
    summary:
      'Get full sales return / credit note details including items, GST split, inventory movements, and audit logs',
  })
  @ApiParam({ name: 'id', description: 'Sales Return ID' })
  @ApiResponse({ status: 200, description: 'Sales return details returned' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 404, description: 'Sales return not found' })
  async getReturn(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const data = await this.salesReturnsService.getReturn(user.businessId, id);
    return { ok: true, data };
  }

  @Patch(':id')
  @ApiOperation({
    summary:
      'Update reason, notes, or settlement preferences on a pending sales return',
  })
  @ApiParam({ name: 'id', description: 'Sales Return ID' })
  @ApiBody({ type: UpdateSalesReturnDto })
  @ApiResponse({
    status: 200,
    description: 'Sales return updated successfully',
  })
  @ApiResponse({
    status: 400,
    description: 'Validation failed or sales return is not pending',
  })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 404, description: 'Sales return not found' })
  async updateReturn(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(
      new ZodValidationPipe(
        UpdateSalesReturnSchema as unknown as ZodSchema<UpdateSalesReturnInput>,
      ),
    )
    body: UpdateSalesReturnInput,
  ) {
    const data = await this.salesReturnsService.updateReturn(
      user.businessId,
      user.userId,
      id,
      body,
    );
    return { ok: true, data };
  }

  @Post(':id/approve')
  @UseGuards(SalesReturnApprovalGuard)
  @ApiOperation({
    summary:
      'Approve a pending sales return, restock saleable items, record damaged movements, and issue refund or customer credit',
  })
  @ApiParam({ name: 'id', description: 'Sales Return ID' })
  @ApiResponse({
    status: 201,
    description: 'Sales return approved successfully',
  })
  @ApiResponse({
    status: 400,
    description: 'Sales return is cancelled or missing refundMode',
  })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({
    status: 403,
    description: 'Insufficient permissions to approve sales returns',
  })
  @ApiResponse({ status: 404, description: 'Sales return not found' })
  @ApiResponse({
    status: 409,
    description: 'Sales return is already approved',
  })
  async approveReturn(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const data = await this.salesReturnsService.approveReturn(
      user.businessId,
      user,
      id,
    );
    return { ok: true, data };
  }

  @Post(':id/cancel')
  @UseGuards(SalesReturnApprovalGuard)
  @ApiOperation({
    summary:
      'Cancel a sales return and reverse inventory and settlement effects if previously approved',
  })
  @ApiParam({ name: 'id', description: 'Sales Return ID' })
  @ApiBody({ type: CancelSalesReturnDto })
  @ApiResponse({
    status: 201,
    description: 'Sales return cancelled successfully',
  })
  @ApiResponse({
    status: 400,
    description:
      'Validation failed or restocked stock has already been consumed',
  })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({
    status: 403,
    description: 'Insufficient permissions to cancel sales returns',
  })
  @ApiResponse({ status: 404, description: 'Sales return not found' })
  @ApiResponse({
    status: 409,
    description: 'Sales return is already cancelled',
  })
  async cancelReturn(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(
      new ZodValidationPipe(
        CancelSalesReturnSchema as unknown as ZodSchema<CancelSalesReturnInput>,
      ),
    )
    body: CancelSalesReturnInput,
  ) {
    const data = await this.salesReturnsService.cancelReturn(
      user.businessId,
      user,
      id,
      body,
    );
    return { ok: true, data };
  }
}

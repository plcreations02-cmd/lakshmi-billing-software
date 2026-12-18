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
import {
  CancelPurchaseBillDto,
  CancelPurchaseBillInput,
  CancelPurchaseBillSchema,
  CreatePurchaseBillDto,
  CreatePurchaseBillInput,
  CreatePurchaseBillSchema,
  ListPurchaseBillsQuery,
  ListPurchaseBillsQuerySchema,
  UpdatePurchaseBillDto,
  UpdatePurchaseBillInput,
  UpdatePurchaseBillSchema,
} from './purchases.schemas';
import { PurchasesService } from './purchases.service';

@ApiTags('Purchases')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, BusinessScopeGuard)
@Controller('api/purchases/bills')
export class PurchasesController {
  constructor(private readonly purchasesService: PurchasesService) {}

  @Post()
  @ApiOperation({
    summary:
      'Create a purchase bill with authoritative totals, stock increase, batch/expiry tracking, and supplier payment recording',
  })
  @ApiHeader({
    name: 'idempotency-key',
    required: false,
    description: 'Optional idempotency key to prevent duplicate purchase bill creation',
  })
  @ApiBody({ type: CreatePurchaseBillDto })
  @ApiResponse({ status: 201, description: 'Purchase bill created successfully' })
  @ApiResponse({
    status: 400,
    description: 'Validation failed or selected party is not a supplier',
  })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({
    status: 403,
    description: 'Access denied for target business, branch, or warehouse',
  })
  @ApiResponse({ status: 404, description: 'Supplier or product not found' })
  @ApiResponse({
    status: 409,
    description: 'Idempotency key reused with a different payload',
  })
  async createBill(
    @CurrentUser() user: AuthenticatedUser,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body(
      new ZodValidationPipe(
        CreatePurchaseBillSchema as unknown as ZodSchema<CreatePurchaseBillInput>,
      ),
    )
    body: CreatePurchaseBillInput,
  ) {
    const data = await this.purchasesService.createBill(
      user.businessId,
      user.userId,
      body,
      idempotencyKey,
    );
    return { ok: true, data };
  }

  @Get()
  @ApiOperation({
    summary: 'List purchase bills with search, filters, and pagination',
  })
  @ApiResponse({ status: 200, description: 'Purchase bills list returned' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({
    status: 403,
    description: 'Access denied for target business or branch',
  })
  async listBills(
    @CurrentUser() user: AuthenticatedUser,
    @Query(
      new ZodValidationPipe(
        ListPurchaseBillsQuerySchema as unknown as ZodSchema<ListPurchaseBillsQuery>,
      ),
    )
    query: ListPurchaseBillsQuery,
  ) {
    const data = await this.purchasesService.listBills(user.businessId, query);
    return { ok: true, data };
  }

  @Get(':id')
  @ApiOperation({
    summary:
      'Get full purchase bill details including line items, GST split, and payment transactions',
  })
  @ApiParam({ name: 'id', description: 'Purchase Bill ID' })
  @ApiResponse({ status: 200, description: 'Purchase bill details returned' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 404, description: 'Purchase bill not found' })
  async getBill(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const data = await this.purchasesService.getBill(user.businessId, id);
    return { ok: true, data };
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Update non-financial metadata (dueDate, notes) on a purchase bill',
  })
  @ApiParam({ name: 'id', description: 'Purchase Bill ID' })
  @ApiBody({ type: UpdatePurchaseBillDto })
  @ApiResponse({ status: 200, description: 'Purchase bill updated successfully' })
  @ApiResponse({
    status: 400,
    description: 'Validation failed or purchase bill is cancelled',
  })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 404, description: 'Purchase bill not found' })
  async updateBill(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(
      new ZodValidationPipe(
        UpdatePurchaseBillSchema as unknown as ZodSchema<UpdatePurchaseBillInput>,
      ),
    )
    body: UpdatePurchaseBillInput,
  ) {
    const data = await this.purchasesService.updateBill(
      user.businessId,
      user.userId,
      id,
      body,
    );
    return { ok: true, data };
  }

  @Post(':id/cancel')
  @ApiOperation({
    summary:
      'Cancel a purchase bill, reverse stock if unconsumed, reverse unpaid supplier balance, and record payment reversal',
  })
  @ApiParam({ name: 'id', description: 'Purchase Bill ID' })
  @ApiBody({ type: CancelPurchaseBillDto })
  @ApiResponse({
    status: 201,
    description: 'Purchase bill cancelled successfully',
  })
  @ApiResponse({
    status: 400,
    description: 'Validation failed or purchased stock has already been consumed',
  })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 404, description: 'Purchase bill not found' })
  @ApiResponse({
    status: 409,
    description: 'Purchase bill is already cancelled',
  })
  async cancelBill(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(
      new ZodValidationPipe(
        CancelPurchaseBillSchema as unknown as ZodSchema<CancelPurchaseBillInput>,
      ),
    )
    body: CancelPurchaseBillInput,
  ) {
    const data = await this.purchasesService.cancelBill(
      user.businessId,
      user.userId,
      id,
      body,
    );
    return { ok: true, data };
  }
}

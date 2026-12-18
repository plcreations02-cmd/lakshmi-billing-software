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
  CancelSalesInvoiceDto,
  CancelSalesInvoiceInput,
  CancelSalesInvoiceSchema,
  CreateSalesInvoiceDto,
  CreateSalesInvoiceInput,
  CreateSalesInvoiceSchema,
  ListSalesInvoicesQuery,
  ListSalesInvoicesQuerySchema,
  UpdateSalesInvoiceDto,
  UpdateSalesInvoiceInput,
  UpdateSalesInvoiceSchema,
} from './sales.schemas';
import { SalesService } from './sales.service';

@ApiTags('Sales')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, BusinessScopeGuard)
@Controller('api/sales/invoices')
export class SalesController {
  constructor(private readonly salesService: SalesService) {}

  @Post()
  @ApiOperation({
    summary:
      'Create a sales invoice with authoritative totals, stock deduction, and payment recording',
  })
  @ApiHeader({
    name: 'idempotency-key',
    required: false,
    description: 'Optional idempotency key to prevent duplicate invoice creation',
  })
  @ApiBody({ type: CreateSalesInvoiceDto })
  @ApiResponse({ status: 201, description: 'Sales invoice created successfully' })
  @ApiResponse({
    status: 400,
    description: 'Validation failed or insufficient stock',
  })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({
    status: 403,
    description: 'Access denied for target business, branch, or warehouse',
  })
  @ApiResponse({ status: 404, description: 'Customer or product not found' })
  @ApiResponse({
    status: 409,
    description: 'Idempotency key reused with a different payload',
  })
  async createInvoice(
    @CurrentUser() user: AuthenticatedUser,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body(
      new ZodValidationPipe(
        CreateSalesInvoiceSchema as unknown as ZodSchema<CreateSalesInvoiceInput>,
      ),
    )
    body: CreateSalesInvoiceInput,
  ) {
    const data = await this.salesService.createInvoice(
      user.businessId,
      user.userId,
      body,
      idempotencyKey,
    );
    return { ok: true, data };
  }

  @Get()
  @ApiOperation({
    summary: 'List sales invoices with search, filters, and pagination',
  })
  @ApiResponse({ status: 200, description: 'Sales invoices list returned' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({
    status: 403,
    description: 'Access denied for target business or branch',
  })
  async listInvoices(
    @CurrentUser() user: AuthenticatedUser,
    @Query(
      new ZodValidationPipe(
        ListSalesInvoicesQuerySchema as unknown as ZodSchema<ListSalesInvoicesQuery>,
      ),
    )
    query: ListSalesInvoicesQuery,
  ) {
    const data = await this.salesService.listInvoices(user.businessId, query);
    return { ok: true, data };
  }

  @Get(':id')
  @ApiOperation({
    summary:
      'Get full sales invoice details including line items, GST split, and payment transactions',
  })
  @ApiParam({ name: 'id', description: 'Sales Invoice ID' })
  @ApiResponse({ status: 200, description: 'Sales invoice details returned' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 404, description: 'Sales invoice not found' })
  async getInvoice(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const data = await this.salesService.getInvoice(user.businessId, id);
    return { ok: true, data };
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Update non-financial metadata (dueDate, notes) on a sales invoice',
  })
  @ApiParam({ name: 'id', description: 'Sales Invoice ID' })
  @ApiBody({ type: UpdateSalesInvoiceDto })
  @ApiResponse({ status: 200, description: 'Sales invoice updated successfully' })
  @ApiResponse({
    status: 400,
    description: 'Validation failed or invoice is cancelled',
  })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 404, description: 'Sales invoice not found' })
  async updateInvoice(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(
      new ZodValidationPipe(
        UpdateSalesInvoiceSchema as unknown as ZodSchema<UpdateSalesInvoiceInput>,
      ),
    )
    body: UpdateSalesInvoiceInput,
  ) {
    const data = await this.salesService.updateInvoice(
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
      'Cancel a sales invoice, restore stock, reverse unpaid balance, and record payment reversal',
  })
  @ApiParam({ name: 'id', description: 'Sales Invoice ID' })
  @ApiBody({ type: CancelSalesInvoiceDto })
  @ApiResponse({ status: 201, description: 'Sales invoice cancelled successfully' })
  @ApiResponse({ status: 400, description: 'Validation failed' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 404, description: 'Sales invoice not found' })
  @ApiResponse({ status: 409, description: 'Sales invoice is already cancelled' })
  async cancelInvoice(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(
      new ZodValidationPipe(
        CancelSalesInvoiceSchema as unknown as ZodSchema<CancelSalesInvoiceInput>,
      ),
    )
    body: CancelSalesInvoiceInput,
  ) {
    const data = await this.salesService.cancelInvoice(
      user.businessId,
      user.userId,
      id,
      body,
    );
    return { ok: true, data };
  }
}

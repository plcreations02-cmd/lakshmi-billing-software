import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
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
  CancelPaymentDto,
  CancelPaymentInput,
  CancelPaymentSchema,
  CreatePayoutDto,
  CreatePayoutInput,
  CreatePayoutSchema,
  CreateReceiptDto,
  CreateReceiptInput,
  CreateReceiptSchema,
  ListPaymentsQuery,
  ListPaymentsQuerySchema,
} from './payments.schemas';
import { PaymentsService } from './payments.service';

@ApiTags('Payments')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, BusinessScopeGuard)
@Controller('api/payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post('receipts')
  @ApiOperation({
    summary:
      'Record a customer payment receipt with optional multi-invoice allocations and advance/unallocated tracking',
  })
  @ApiHeader({
    name: 'idempotency-key',
    required: false,
    description: 'Optional idempotency key to prevent duplicate receipt creation',
  })
  @ApiBody({ type: CreateReceiptDto })
  @ApiResponse({ status: 201, description: 'Receipt created successfully' })
  @ApiResponse({
    status: 400,
    description:
      'Validation failed, invalid party type, cancelled invoice, or excessive allocation',
  })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({
    status: 403,
    description: 'Access denied for target business or branch',
  })
  @ApiResponse({
    status: 404,
    description: 'Customer or sales invoice not found',
  })
  @ApiResponse({
    status: 409,
    description: 'Idempotency key reused with a different payload',
  })
  async createReceipt(
    @CurrentUser() user: AuthenticatedUser,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body(
      new ZodValidationPipe(
        CreateReceiptSchema as unknown as ZodSchema<CreateReceiptInput>,
      ),
    )
    body: CreateReceiptInput,
  ) {
    const data = await this.paymentsService.createReceipt(
      user.businessId,
      user.userId,
      body,
      idempotencyKey,
    );
    return { ok: true, data };
  }

  @Post('payouts')
  @ApiOperation({
    summary:
      'Record a supplier payment payout with optional multi-bill allocations and advance/unallocated tracking',
  })
  @ApiHeader({
    name: 'idempotency-key',
    required: false,
    description: 'Optional idempotency key to prevent duplicate payout creation',
  })
  @ApiBody({ type: CreatePayoutDto })
  @ApiResponse({ status: 201, description: 'Payout created successfully' })
  @ApiResponse({
    status: 400,
    description:
      'Validation failed, invalid party type, cancelled bill, or excessive allocation',
  })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({
    status: 403,
    description: 'Access denied for target business or branch',
  })
  @ApiResponse({
    status: 404,
    description: 'Supplier or purchase bill not found',
  })
  @ApiResponse({
    status: 409,
    description: 'Idempotency key reused with a different payload',
  })
  async createPayout(
    @CurrentUser() user: AuthenticatedUser,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body(
      new ZodValidationPipe(
        CreatePayoutSchema as unknown as ZodSchema<CreatePayoutInput>,
      ),
    )
    body: CreatePayoutInput,
  ) {
    const data = await this.paymentsService.createPayout(
      user.businessId,
      user.userId,
      body,
      idempotencyKey,
    );
    return { ok: true, data };
  }

  @Get()
  @ApiOperation({
    summary:
      'List payment receipts and payouts with filters, search, pagination, and summary totals',
  })
  @ApiResponse({ status: 200, description: 'Payments list returned' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({
    status: 403,
    description: 'Access denied for target business or branch',
  })
  async listPayments(
    @CurrentUser() user: AuthenticatedUser,
    @Query(
      new ZodValidationPipe(
        ListPaymentsQuerySchema as unknown as ZodSchema<ListPaymentsQuery>,
      ),
    )
    query: ListPaymentsQuery,
  ) {
    const data = await this.paymentsService.listPayments(
      user.businessId,
      query,
    );
    return { ok: true, data };
  }

  @Get('party/:partyId')
  @ApiOperation({
    summary: 'List paginated payment transactions for a specific party',
  })
  @ApiParam({ name: 'partyId', description: 'Party ID' })
  @ApiResponse({ status: 200, description: 'Party payments returned' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({
    status: 403,
    description: 'Access denied for target business or branch',
  })
  @ApiResponse({ status: 404, description: 'Party not found' })
  async getPartyPayments(
    @CurrentUser() user: AuthenticatedUser,
    @Param('partyId') partyId: string,
    @Query(
      new ZodValidationPipe(
        ListPaymentsQuerySchema as unknown as ZodSchema<ListPaymentsQuery>,
      ),
    )
    query: ListPaymentsQuery,
  ) {
    const data = await this.paymentsService.getPartyPayments(
      user.businessId,
      partyId,
      query,
    );
    return { ok: true, data };
  }

  @Get(':id')
  @ApiOperation({
    summary:
      'Get full payment transaction details including allocations and cancellation metadata',
  })
  @ApiParam({ name: 'id', description: 'Payment Transaction ID' })
  @ApiResponse({ status: 200, description: 'Payment details returned' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 404, description: 'Payment transaction not found' })
  async getPayment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const data = await this.paymentsService.getPayment(user.businessId, id);
    return { ok: true, data };
  }

  @Post(':id/cancel')
  @ApiOperation({
    summary:
      'Cancel a posted payment transaction, reversing all document allocations and restoring party balance',
  })
  @ApiParam({ name: 'id', description: 'Payment Transaction ID' })
  @ApiBody({ type: CancelPaymentDto })
  @ApiResponse({ status: 201, description: 'Payment cancelled successfully' })
  @ApiResponse({ status: 400, description: 'Validation failed' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 404, description: 'Payment transaction not found' })
  @ApiResponse({
    status: 409,
    description: 'Payment transaction is already cancelled',
  })
  async cancelPayment(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(
      new ZodValidationPipe(
        CancelPaymentSchema as unknown as ZodSchema<CancelPaymentInput>,
      ),
    )
    body: CancelPaymentInput,
  ) {
    const data = await this.paymentsService.cancelPayment(
      user.businessId,
      user.userId,
      id,
      body,
    );
    return { ok: true, data };
  }
}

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
import { ExpenseRoleGuard } from './expense-role.guard';
import {
  CancelExpenseDto,
  CancelExpenseInput,
  CancelExpenseSchema,
  CreateExpenseDto,
  CreateExpenseInput,
  CreateExpenseSchema,
  ExpenseSummaryQuery,
  ExpenseSummaryQuerySchema,
  ListExpensesQuery,
  ListExpensesQuerySchema,
  UpdateExpenseDto,
  UpdateExpenseInput,
  UpdateExpenseSchema,
} from './expenses.schemas';
import { ExpensesService } from './expenses.service';

@ApiTags('Expenses')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, BusinessScopeGuard, ExpenseRoleGuard)
@Controller('api/expenses')
export class ExpensesController {
  constructor(private readonly expensesService: ExpensesService) {}

  @Get('categories')
  @ApiOperation({
    summary: 'List default and custom expense categories for the business',
  })
  @ApiResponse({ status: 200, description: 'Expense categories returned' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Insufficient permissions' })
  async getCategories(@CurrentUser() user: AuthenticatedUser) {
    const data = await this.expensesService.getCategories(user.businessId);
    return { ok: true, data };
  }

  @Get('summary')
  @ApiOperation({
    summary:
      'Get posted expense totals, petty cash vs regular split, category breakdown, and monthly breakdown',
  })
  @ApiResponse({ status: 200, description: 'Expense summary returned' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({
    status: 403,
    description: 'Insufficient permissions or access denied for target branch',
  })
  async getSummary(
    @CurrentUser() user: AuthenticatedUser,
    @Query(
      new ZodValidationPipe(
        ExpenseSummaryQuerySchema as unknown as ZodSchema<ExpenseSummaryQuery>,
      ),
    )
    query: ExpenseSummaryQuery,
  ) {
    const data = await this.expensesService.getSummary(user.businessId, query);
    return { ok: true, data };
  }

  @Post()
  @ApiOperation({
    summary:
      'Record a regular or petty cash expense with linked OUT payment transaction and optional receipt metadata',
  })
  @ApiHeader({
    name: 'idempotency-key',
    required: false,
    description: 'Optional idempotency key to prevent duplicate expense creation',
  })
  @ApiBody({ type: CreateExpenseDto })
  @ApiResponse({ status: 201, description: 'Expense created successfully' })
  @ApiResponse({ status: 400, description: 'Validation failed' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({
    status: 403,
    description: 'Insufficient permissions or access denied for target branch',
  })
  @ApiResponse({
    status: 409,
    description: 'Idempotency key reused with a different payload',
  })
  async createExpense(
    @CurrentUser() user: AuthenticatedUser,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Body(
      new ZodValidationPipe(
        CreateExpenseSchema as unknown as ZodSchema<CreateExpenseInput>,
      ),
    )
    body: CreateExpenseInput,
  ) {
    const data = await this.expensesService.createExpense(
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
      'List expenses with filters, search, pagination, and posted summary totals',
  })
  @ApiResponse({ status: 200, description: 'Expenses list returned' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({
    status: 403,
    description: 'Insufficient permissions or access denied for target branch',
  })
  async listExpenses(
    @CurrentUser() user: AuthenticatedUser,
    @Query(
      new ZodValidationPipe(
        ListExpensesQuerySchema as unknown as ZodSchema<ListExpensesQuery>,
      ),
    )
    query: ListExpensesQuery,
  ) {
    const data = await this.expensesService.listExpenses(user.businessId, query);
    return { ok: true, data };
  }

  @Get(':id')
  @ApiOperation({
    summary:
      'Get full expense detail including linked payment transaction, receipt metadata, and audit logs',
  })
  @ApiParam({ name: 'id', description: 'Expense ID' })
  @ApiResponse({ status: 200, description: 'Expense detail returned' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Insufficient permissions' })
  @ApiResponse({ status: 404, description: 'Expense not found' })
  async getExpense(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const data = await this.expensesService.getExpense(user.businessId, id);
    return { ok: true, data };
  }

  @Patch(':id')
  @ApiOperation({
    summary:
      'Update permitted metadata on a posted expense while preserving authoritative amount and payment mode',
  })
  @ApiParam({ name: 'id', description: 'Expense ID' })
  @ApiBody({ type: UpdateExpenseDto })
  @ApiResponse({ status: 200, description: 'Expense updated successfully' })
  @ApiResponse({
    status: 400,
    description: 'Validation failed or expense is cancelled',
  })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Insufficient permissions' })
  @ApiResponse({ status: 404, description: 'Expense not found' })
  async updateExpense(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(
      new ZodValidationPipe(
        UpdateExpenseSchema as unknown as ZodSchema<UpdateExpenseInput>,
      ),
    )
    body: UpdateExpenseInput,
  ) {
    const data = await this.expensesService.updateExpense(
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
      'Cancel a posted expense and create a reversing IN payment transaction',
  })
  @ApiParam({ name: 'id', description: 'Expense ID' })
  @ApiBody({ type: CancelExpenseDto })
  @ApiResponse({ status: 201, description: 'Expense cancelled successfully' })
  @ApiResponse({ status: 400, description: 'Validation failed' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  @ApiResponse({ status: 403, description: 'Insufficient permissions' })
  @ApiResponse({ status: 404, description: 'Expense not found' })
  @ApiResponse({ status: 409, description: 'Expense is already cancelled' })
  async cancelExpense(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(
      new ZodValidationPipe(
        CancelExpenseSchema as unknown as ZodSchema<CancelExpenseInput>,
      ),
    )
    body: CancelExpenseInput,
  ) {
    const data = await this.expensesService.cancelExpense(
      user.businessId,
      user.userId,
      id,
      body,
    );
    return { ok: true, data };
  }
}

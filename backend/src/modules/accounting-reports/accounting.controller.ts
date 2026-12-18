import {
  Body,
  Controller,
  Delete,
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
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { BusinessScopeGuard } from '../identity-access/business-scope.guard';
import {
  AuthenticatedUser,
  CurrentUser,
} from '../identity-access/current-user.decorator';
import { JwtAuthGuard } from '../identity-access/jwt-auth.guard';
import { AccountingRoleGuard } from './accounting.role-guard';
import {
  AccountingSummaryQuery,
  AccountingSummaryQuerySchema,
  BalanceSheetQuery,
  BalanceSheetQuerySchema,
  CreateAccountDto,
  CreateAccountInput,
  CreateAccountSchema,
  CreateJournalDto,
  CreateJournalInput,
  CreateJournalSchema,
  CreateOpeningBalancesDto,
  CreateOpeningBalancesInput,
  CreateOpeningBalancesSchema,
  LedgerQuery,
  LedgerQuerySchema,
  ListAccountsQuery,
  ListAccountsQuerySchema,
  ListJournalsQuery,
  ListJournalsQuerySchema,
  ProfitLossQuery,
  ProfitLossQuerySchema,
  ReverseJournalDto,
  ReverseJournalInput,
  ReverseJournalSchema,
  TrialBalanceQuery,
  TrialBalanceQuerySchema,
  UpdateAccountDto,
  UpdateAccountInput,
  UpdateAccountSchema,
} from './accounting.schemas';
import { AccountingService } from './accounting.service';

@ApiTags('Accounting')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, BusinessScopeGuard)
@Controller('api/accounting')
export class AccountingController {
  constructor(private readonly accountingService: AccountingService) {}

  @Get('summary')
  @ApiOperation({ summary: 'Get accounting KPIs and period summary' })
  @ApiResponse({ status: 200, description: 'Accounting summary returned' })
  async getSummary(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(AccountingSummaryQuerySchema))
    query: AccountingSummaryQuery,
  ) {
    const data = await this.accountingService.getSummary(
      user.businessId,
      query,
    );
    return { ok: true, data };
  }

  // --- Chart of Accounts ---

  @Get('accounts')
  @ApiOperation({ summary: 'List chart of accounts for the business' })
  @ApiResponse({ status: 200, description: 'Accounts list returned' })
  async getAccounts(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(ListAccountsQuerySchema))
    query: ListAccountsQuery,
  ) {
    const data = await this.accountingService.getAccounts(
      user.businessId,
      query,
    );
    return { ok: true, data };
  }

  @Post('accounts')
  @UseGuards(AccountingRoleGuard)
  @ApiOperation({ summary: 'Create a custom account in chart of accounts' })
  @ApiBody({ type: CreateAccountDto })
  @ApiResponse({ status: 201, description: 'Account created' })
  @ApiResponse({ status: 403, description: 'Insufficient permissions' })
  async createAccount(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(CreateAccountSchema)) body: CreateAccountInput,
  ) {
    const data = await this.accountingService.createAccount(
      user.businessId,
      user.userId,
      body,
    );
    return { ok: true, data };
  }

  @Patch('accounts/:id')
  @UseGuards(AccountingRoleGuard)
  @ApiOperation({ summary: 'Update an account in chart of accounts' })
  @ApiParam({ name: 'id', description: 'Account ID' })
  @ApiBody({ type: UpdateAccountDto })
  @ApiResponse({ status: 200, description: 'Account updated' })
  @ApiResponse({ status: 403, description: 'Insufficient permissions' })
  async updateAccount(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdateAccountSchema)) body: UpdateAccountInput,
  ) {
    const data = await this.accountingService.updateAccount(
      user.businessId,
      id,
      user.userId,
      body,
    );
    return { ok: true, data };
  }

  @Delete('accounts/:id')
  @UseGuards(AccountingRoleGuard)
  @ApiOperation({
    summary: 'Delete a custom account (blocked if system or has journal lines)',
  })
  @ApiParam({ name: 'id', description: 'Account ID' })
  @ApiResponse({ status: 200, description: 'Account deleted' })
  @ApiResponse({ status: 400, description: 'Account cannot be deleted' })
  @ApiResponse({ status: 403, description: 'Insufficient permissions' })
  async deleteAccount(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const data = await this.accountingService.deleteAccount(
      user.businessId,
      id,
      user.userId,
    );
    return { ok: true, data };
  }

  // --- Journal Entries ---

  @Get('journals')
  @ApiOperation({ summary: 'List journal entries with pagination and filters' })
  @ApiResponse({ status: 200, description: 'Journal entries returned' })
  async getJournals(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(ListJournalsQuerySchema))
    query: ListJournalsQuery,
  ) {
    const data = await this.accountingService.getJournals(
      user.businessId,
      query,
    );
    return { ok: true, data };
  }

  @Get('journals/:id')
  @ApiOperation({ summary: 'Get a journal entry by ID' })
  @ApiParam({ name: 'id', description: 'Journal entry ID' })
  @ApiResponse({ status: 200, description: 'Journal entry returned' })
  async getJournalById(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const data = await this.accountingService.getJournalById(
      user.businessId,
      id,
    );
    return { ok: true, data };
  }

  @Post('journals')
  @UseGuards(AccountingRoleGuard)
  @ApiOperation({ summary: 'Create a manual journal entry (draft or posted)' })
  @ApiBody({ type: CreateJournalDto })
  @ApiResponse({ status: 201, description: 'Journal entry created' })
  @ApiResponse({ status: 400, description: 'Unbalanced or invalid lines' })
  @ApiResponse({ status: 403, description: 'Insufficient permissions' })
  async createManualJournal(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(CreateJournalSchema)) body: CreateJournalInput,
  ) {
    const data = await this.accountingService.createManualJournal(
      user.businessId,
      user.userId,
      body,
    );
    return { ok: true, data };
  }

  @Post('journals/:id/post')
  @UseGuards(AccountingRoleGuard)
  @ApiOperation({ summary: 'Post a draft journal entry' })
  @ApiParam({ name: 'id', description: 'Journal entry ID' })
  @ApiResponse({ status: 200, description: 'Journal entry posted' })
  @ApiResponse({ status: 403, description: 'Insufficient permissions' })
  async postDraftJournal(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    const data = await this.accountingService.postDraftJournal(
      user.businessId,
      id,
      user.userId,
    );
    return { ok: true, data };
  }

  @Post('journals/:id/reverse')
  @UseGuards(AccountingRoleGuard)
  @ApiOperation({ summary: 'Reverse a posted journal entry' })
  @ApiParam({ name: 'id', description: 'Journal entry ID' })
  @ApiBody({ type: ReverseJournalDto })
  @ApiResponse({ status: 201, description: 'Reversal journal created' })
  @ApiResponse({ status: 403, description: 'Insufficient permissions' })
  async reverseJournal(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(ReverseJournalSchema))
    body: ReverseJournalInput,
  ) {
    const data = await this.accountingService.reverseJournalById(
      user.businessId,
      id,
      user.userId,
      body,
    );
    return { ok: true, data };
  }

  // --- Opening Balances ---

  @Post('opening-balances')
  @UseGuards(AccountingRoleGuard)
  @ApiOperation({ summary: 'Post balanced opening balances journal' })
  @ApiBody({ type: CreateOpeningBalancesDto })
  @ApiResponse({ status: 201, description: 'Opening balances posted' })
  @ApiResponse({
    status: 409,
    description: 'Active opening balance journal already exists',
  })
  @ApiResponse({ status: 403, description: 'Insufficient permissions' })
  async createOpeningBalances(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(CreateOpeningBalancesSchema))
    body: CreateOpeningBalancesInput,
  ) {
    const data = await this.accountingService.createOpeningBalances(
      user.businessId,
      user.userId,
      body,
    );
    return { ok: true, data };
  }

  // --- Financial Reports ---

  @Get('ledger')
  @ApiOperation({
    summary: 'Get general ledger for an account with running balances',
  })
  @ApiResponse({ status: 200, description: 'General ledger returned' })
  async getLedger(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(LedgerQuerySchema)) query: LedgerQuery,
  ) {
    const data = await this.accountingService.getLedger(user.businessId, query);
    return { ok: true, data };
  }

  @Get('trial-balance')
  @ApiOperation({ summary: 'Get trial balance report' })
  @ApiResponse({ status: 200, description: 'Trial balance returned' })
  async getTrialBalance(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(TrialBalanceQuerySchema))
    query: TrialBalanceQuery,
  ) {
    const data = await this.accountingService.getTrialBalance(
      user.businessId,
      query,
    );
    return { ok: true, data };
  }

  @Get('profit-loss')
  @ApiOperation({
    summary: 'Get Profit & Loss statement (Indian FY Apr-Mar, GST excluded)',
  })
  @ApiResponse({ status: 200, description: 'Profit & Loss statement returned' })
  async getProfitAndLoss(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(ProfitLossQuerySchema))
    query: ProfitLossQuery,
  ) {
    const data = await this.accountingService.getProfitAndLoss(
      user.businessId,
      query,
    );
    return { ok: true, data };
  }

  @Get('balance-sheet')
  @ApiOperation({ summary: 'Get Balance Sheet report' })
  @ApiResponse({ status: 200, description: 'Balance Sheet returned' })
  async getBalanceSheet(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(BalanceSheetQuerySchema))
    query: BalanceSheetQuery,
  ) {
    const data = await this.accountingService.getBalanceSheet(
      user.businessId,
      query,
    );
    return { ok: true, data };
  }
}

import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AccountCategory,
  JournalSourceType,
  JournalStatus,
  NormalBalance,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  DEFAULT_CHART_OF_ACCOUNTS,
  SYSTEM_ACCOUNT_CODES,
} from './accounting.defaults';
import {
  computeSignedAccountBalance,
  formatMoney,
  getDefaultNormalBalanceForCategory,
  getIndianFinancialYearRange,
  getIndianFiscalYear,
  JournalLineInput,
  roundMoney,
  validateBalancedJournalLines,
  ZERO,
} from './accounting.math';
import {
  AccountingSummaryQuery,
  BalanceSheetQuery,
  CreateAccountInput,
  CreateJournalInput,
  CreateOpeningBalancesInput,
  LedgerQuery,
  ListAccountsQuery,
  ListJournalsQuery,
  ProfitLossQuery,
  ReverseJournalInput,
  TrialBalanceQuery,
  UpdateAccountInput,
} from './accounting.schemas';

export interface PostJournalParams {
  businessId: string;
  branchId?: string | null;
  entryDate?: Date;
  description: string;
  sourceType?: JournalSourceType;
  sourceId?: string | null;
  sourceReference?: string | null;
  status?: JournalStatus;
  actorUserId?: string | null;
  reversedEntryId?: string | null;
  reversalReason?: string | null;
  lines: JournalLineInput[];
}

export interface ReverseJournalBySourceParams {
  businessId: string;
  sourceType: JournalSourceType;
  sourceId: string;
  reversalSourceType?: JournalSourceType;
  reversalSourceId?: string | null;
  sourceReference?: string | null;
  reason?: string;
  reversalDate?: Date;
  actorUserId?: string | null;
}

export interface PostSalesInvoiceParams {
  businessId: string;
  branchId?: string | null;
  invoiceId: string;
  invoiceNumber: string;
  entryDate?: Date;
  actorUserId?: string | null;
  customerName?: string | null;
  totalAmount: Prisma.Decimal.Value;
  cgstAmount?: Prisma.Decimal.Value;
  sgstAmount?: Prisma.Decimal.Value;
  igstAmount?: Prisma.Decimal.Value;
  cogsAmount?: Prisma.Decimal.Value;
}

export interface PostPaymentParams {
  businessId: string;
  branchId?: string | null;
  paymentId: string;
  referenceNumber: string;
  direction: 'IN' | 'OUT';
  mode: string;
  amount: Prisma.Decimal.Value;
  entryDate?: Date;
  actorUserId?: string | null;
  partyName?: string | null;
}

export interface PostPurchaseBillParams {
  businessId: string;
  branchId?: string | null;
  billId: string;
  billNumber: string;
  entryDate?: Date;
  actorUserId?: string | null;
  supplierName?: string | null;
  totalAmount: Prisma.Decimal.Value;
  cgstAmount?: Prisma.Decimal.Value;
  sgstAmount?: Prisma.Decimal.Value;
  igstAmount?: Prisma.Decimal.Value;
}

export interface PostExpenseParams {
  businessId: string;
  branchId?: string | null;
  expenseId: string;
  referenceNumber: string;
  category: string;
  title: string;
  amount: Prisma.Decimal.Value;
  paymentMode: string;
  isPettyCash?: boolean;
  entryDate?: Date;
  actorUserId?: string | null;
}

export interface PostSalesReturnParams {
  businessId: string;
  branchId?: string | null;
  salesReturnId: string;
  returnNumber: string;
  entryDate?: Date;
  actorUserId?: string | null;
  totalAmount: Prisma.Decimal.Value;
  cgstAmount?: Prisma.Decimal.Value;
  sgstAmount?: Prisma.Decimal.Value;
  igstAmount?: Prisma.Decimal.Value;
  restockCostAmount?: Prisma.Decimal.Value;
}

export interface PostPurchaseReturnParams {
  businessId: string;
  branchId?: string | null;
  purchaseReturnId: string;
  returnNumber: string;
  entryDate?: Date;
  actorUserId?: string | null;
  totalAmount: Prisma.Decimal.Value;
  cgstAmount?: Prisma.Decimal.Value;
  sgstAmount?: Prisma.Decimal.Value;
  igstAmount?: Prisma.Decimal.Value;
}

@Injectable()
export class AccountingService {
  constructor(private readonly prisma: PrismaService) {}

  async seedDefaultAccountsInTx(
    tx: Prisma.TransactionClient,
    businessId: string,
  ): Promise<void> {
    if (!tx?.account?.findMany) {
      return;
    }

    const existing = await tx.account.findMany({
      where: { businessId },
      select: { code: true, systemCode: true },
    });

    const existingCodes = new Set(existing.map((a) => a.code));
    const existingSystemCodes = new Set(
      existing.map((a) => a.systemCode).filter((c): c is string => Boolean(c)),
    );

    const toCreate = DEFAULT_CHART_OF_ACCOUNTS.filter(
      (def) =>
        !existingCodes.has(def.code) && !existingSystemCodes.has(def.systemCode),
    );

    if (toCreate.length === 0) {
      return;
    }

    await tx.account.createMany({
      data: toCreate.map((def) => ({
        businessId,
        code: def.code,
        name: def.name,
        category: def.category,
        subType: def.subType,
        systemCode: def.systemCode,
        normalBalance: def.normalBalance,
        isSystem: def.isSystem,
        isActive: true,
        description: def.description,
      })),
      skipDuplicates: true,
    });
  }

  private async resolveSystemAccountsInTx(
    tx: Prisma.TransactionClient,
    businessId: string,
    systemCodes: string[],
  ): Promise<Map<string, string>> {
    await this.seedDefaultAccountsInTx(tx, businessId);

    const accounts = await tx.account.findMany({
      where: {
        businessId,
        systemCode: { in: systemCodes },
      },
      select: { id: true, systemCode: true },
    });

    const map = new Map<string, string>();
    for (const acc of accounts) {
      if (acc.systemCode) {
        map.set(acc.systemCode, acc.id);
      }
    }

    for (const code of systemCodes) {
      if (!map.has(code)) {
        throw new NotFoundException(
          `System account "${code}" not found for business`,
        );
      }
    }

    return map;
  }

  async postJournalInTx(
    tx: Prisma.TransactionClient,
    params: PostJournalParams,
  ) {
    const validated = validateBalancedJournalLines(params.lines);
    const entryDate = params.entryDate ?? new Date();
    const status = params.status ?? JournalStatus.POSTED;
    const sourceType = params.sourceType ?? JournalSourceType.MANUAL;
    const sourceId = params.sourceId ?? null;

    if (sourceId) {
      const existingBySource = await tx.journalEntry.findUnique({
        where: {
          businessId_sourceType_sourceId: {
            businessId: params.businessId,
            sourceType,
            sourceId,
          },
        },
        select: { id: true, journalNumber: true },
      });

      if (existingBySource) {
        throw new ConflictException(
          `Journal entry already exists for ${sourceType} (${sourceId}): ${existingBySource.journalNumber}`,
        );
      }
    }

    if (params.branchId) {
      const branch = await tx.branch.findFirst({
        where: { id: params.branchId, businessId: params.businessId },
        select: { id: true },
      });
      if (!branch) {
        throw new BadRequestException('Branch not found for this business');
      }
    }

    const accountIds = Array.from(
      new Set(validated.lines.map((l) => l.accountId)),
    );
    const accounts = await tx.account.findMany({
      where: {
        businessId: params.businessId,
        id: { in: accountIds },
      },
      select: { id: true, isActive: true, name: true },
    });

    if (accounts.length !== accountIds.length) {
      throw new BadRequestException(
        'One or more journal line accounts do not exist in this business',
      );
    }

    const inactive = accounts.find((a) => !a.isActive);
    if (inactive) {
      throw new BadRequestException(
        `Account "${inactive.name}" is inactive and cannot be posted to`,
      );
    }

    const fiscalYear = getIndianFiscalYear(entryDate);
    const sequence = await tx.documentSequence.upsert({
      where: {
        businessId_docType_fiscalYear: {
          businessId: params.businessId,
          docType: 'JOURNAL',
          fiscalYear,
        },
      },
      create: {
        businessId: params.businessId,
        branchId: params.branchId ?? null,
        docType: 'JOURNAL',
        prefix: 'JRN-',
        nextNumber: 2,
        fiscalYear,
      },
      update: {
        nextNumber: { increment: 1 },
      },
    });

    const assignedSeq = sequence.nextNumber - 1;
    const journalNumber = `${sequence.prefix}${fiscalYear}-${String(assignedSeq).padStart(4, '0')}`;

    const entry = await tx.journalEntry.create({
      data: {
        businessId: params.businessId,
        branchId: params.branchId ?? null,
        journalNumber,
        entryDate,
        postedAt: status === JournalStatus.POSTED ? new Date() : null,
        status,
        sourceType,
        sourceId,
        sourceReference: params.sourceReference ?? null,
        description: params.description.trim(),
        totalDebit: validated.totalDebit,
        totalCredit: validated.totalCredit,
        reversedEntryId: params.reversedEntryId ?? null,
        reversalReason: params.reversalReason ?? null,
        createdByUserId: params.actorUserId ?? null,
        postedByUserId:
          status === JournalStatus.POSTED ? (params.actorUserId ?? null) : null,
        lines: {
          create: validated.lines.map((line, index) => ({
            businessId: params.businessId,
            accountId: line.accountId,
            lineNumber: index + 1,
            description: line.description,
            debit: line.debit,
            credit: line.credit,
          })),
        },
      },
      include: {
        lines: {
          include: {
            account: {
              select: {
                id: true,
                code: true,
                name: true,
                category: true,
                normalBalance: true,
              },
            },
          },
          orderBy: { lineNumber: 'asc' },
        },
      },
    });

    await tx.auditLog.create({
      data: {
        businessId: params.businessId,
        actorUserId: params.actorUserId ?? null,
        action:
          status === JournalStatus.POSTED
            ? 'JOURNAL_POSTED'
            : 'JOURNAL_CREATED',
        entityType: 'JournalEntry',
        entityId: entry.id,
        payload: {
          journalNumber: entry.journalNumber,
          sourceType: entry.sourceType,
          sourceId: entry.sourceId,
          totalDebit: formatMoney(entry.totalDebit),
          totalCredit: formatMoney(entry.totalCredit),
        },
      },
    });

    return entry;
  }

  async reverseJournalBySourceInTx(
    tx: Prisma.TransactionClient,
    params: ReverseJournalBySourceParams,
  ) {
    const original = await tx.journalEntry.findUnique({
      where: {
        businessId_sourceType_sourceId: {
          businessId: params.businessId,
          sourceType: params.sourceType,
          sourceId: params.sourceId,
        },
      },
      include: {
        lines: {
          orderBy: { lineNumber: 'asc' },
        },
      },
    });

    if (!original) {
      return null;
    }

    if (original.status === JournalStatus.REVERSED) {
      throw new ConflictException(
        `Journal ${original.journalNumber} is already reversed`,
      );
    }

    if (original.status !== JournalStatus.POSTED) {
      throw new BadRequestException(
        `Only POSTED journals can be reversed (current status: ${original.status})`,
      );
    }

    const reason = params.reason?.trim() || `Reversal of ${original.journalNumber}`;

    const reversal = await this.postJournalInTx(tx, {
      businessId: params.businessId,
      branchId: original.branchId,
      entryDate: params.reversalDate ?? new Date(),
      description: `Reversal of ${original.journalNumber}: ${reason}`,
      sourceType:
        params.reversalSourceType ?? JournalSourceType.JOURNAL_REVERSAL,
      sourceId: params.reversalSourceId ?? original.id,
      sourceReference: params.sourceReference ?? original.journalNumber,
      status: JournalStatus.POSTED,
      actorUserId: params.actorUserId ?? null,
      reversedEntryId: original.id,
      reversalReason: reason,
      lines: original.lines.map((line) => ({
        accountId: line.accountId,
        debit: line.credit,
        credit: line.debit,
        description: line.description
          ? `Reversal: ${line.description}`
          : `Reversal of ${original.journalNumber}`,
      })),
    });

    await tx.journalEntry.update({
      where: { id: original.id },
      data: {
        status: JournalStatus.REVERSED,
        reversalReason: reason,
      },
    });

    await tx.auditLog.create({
      data: {
        businessId: params.businessId,
        actorUserId: params.actorUserId ?? null,
        action: 'JOURNAL_REVERSED',
        entityType: 'JournalEntry',
        entityId: original.id,
        payload: {
          originalJournalNumber: original.journalNumber,
          reversalJournalId: reversal.id,
          reversalJournalNumber: reversal.journalNumber,
          reason,
        },
      },
    });

    return reversal;
  }

  // --- Auto-Posting Methods ---

  async postSalesInvoiceInTx(
    tx: Prisma.TransactionClient,
    params: PostSalesInvoiceParams,
  ) {
    const total = roundMoney(params.totalAmount);
    if (total.lte(ZERO)) {
      return null;
    }

    const cgst = roundMoney(params.cgstAmount ?? 0);
    const sgst = roundMoney(params.sgstAmount ?? 0);
    const igst = roundMoney(params.igstAmount ?? 0);
    const cogs = roundMoney(params.cogsAmount ?? 0);
    const revenue = roundMoney(total.sub(cgst).sub(sgst).sub(igst));

    const codesToResolve: string[] = [
      SYSTEM_ACCOUNT_CODES.AR,
      SYSTEM_ACCOUNT_CODES.SALES_REVENUE,
    ];
    if (cgst.gt(ZERO)) codesToResolve.push(SYSTEM_ACCOUNT_CODES.OUTPUT_CGST);
    if (sgst.gt(ZERO)) codesToResolve.push(SYSTEM_ACCOUNT_CODES.OUTPUT_SGST);
    if (igst.gt(ZERO)) codesToResolve.push(SYSTEM_ACCOUNT_CODES.OUTPUT_IGST);
    if (cogs.gt(ZERO)) {
      codesToResolve.push(
        SYSTEM_ACCOUNT_CODES.COGS,
        SYSTEM_ACCOUNT_CODES.INVENTORY,
      );
    }

    const acc = await this.resolveSystemAccountsInTx(
      tx,
      params.businessId,
      codesToResolve,
    );

    const lines: JournalLineInput[] = [
      {
        accountId: acc.get(SYSTEM_ACCOUNT_CODES.AR)!,
        debit: total,
        credit: ZERO,
        description: `Sales invoice ${params.invoiceNumber}`,
      },
    ];

    if (revenue.gt(ZERO)) {
      lines.push({
        accountId: acc.get(SYSTEM_ACCOUNT_CODES.SALES_REVENUE)!,
        debit: ZERO,
        credit: revenue,
        description: `Sales revenue ${params.invoiceNumber}`,
      });
    }
    if (cgst.gt(ZERO)) {
      lines.push({
        accountId: acc.get(SYSTEM_ACCOUNT_CODES.OUTPUT_CGST)!,
        debit: ZERO,
        credit: cgst,
        description: `Output CGST ${params.invoiceNumber}`,
      });
    }
    if (sgst.gt(ZERO)) {
      lines.push({
        accountId: acc.get(SYSTEM_ACCOUNT_CODES.OUTPUT_SGST)!,
        debit: ZERO,
        credit: sgst,
        description: `Output SGST ${params.invoiceNumber}`,
      });
    }
    if (igst.gt(ZERO)) {
      lines.push({
        accountId: acc.get(SYSTEM_ACCOUNT_CODES.OUTPUT_IGST)!,
        debit: ZERO,
        credit: igst,
        description: `Output IGST ${params.invoiceNumber}`,
      });
    }
    if (cogs.gt(ZERO)) {
      lines.push(
        {
          accountId: acc.get(SYSTEM_ACCOUNT_CODES.COGS)!,
          debit: cogs,
          credit: ZERO,
          description: `COGS for ${params.invoiceNumber}`,
        },
        {
          accountId: acc.get(SYSTEM_ACCOUNT_CODES.INVENTORY)!,
          debit: ZERO,
          credit: cogs,
          description: `Inventory reduction for ${params.invoiceNumber}`,
        },
      );
    }

    return this.postJournalInTx(tx, {
      businessId: params.businessId,
      branchId: params.branchId,
      entryDate: params.entryDate ?? new Date(),
      description: `Sales Invoice ${params.invoiceNumber}${params.customerName ? ` - ${params.customerName}` : ''}`,
      sourceType: JournalSourceType.SALES_INVOICE,
      sourceId: params.invoiceId,
      sourceReference: params.invoiceNumber,
      actorUserId: params.actorUserId,
      lines,
    });
  }

  async reverseSalesInvoiceInTx(
    tx: Prisma.TransactionClient,
    params: {
      businessId: string;
      invoiceId: string;
      invoiceNumber?: string;
      actorUserId?: string | null;
      reason?: string;
      reversalDate?: Date;
    },
  ) {
    return this.reverseJournalBySourceInTx(tx, {
      businessId: params.businessId,
      sourceType: JournalSourceType.SALES_INVOICE,
      sourceId: params.invoiceId,
      reversalSourceType: JournalSourceType.SALES_INVOICE_CANCEL,
      reversalSourceId: params.invoiceId,
      sourceReference: params.invoiceNumber ?? null,
      reason: params.reason ?? 'Sales invoice cancelled',
      reversalDate: params.reversalDate,
      actorUserId: params.actorUserId,
    });
  }

  async postPaymentInTx(
    tx: Prisma.TransactionClient,
    params: PostPaymentParams,
  ) {
    const amount = roundMoney(params.amount);
    if (amount.lte(ZERO)) {
      return null;
    }

    const cashOrBankCode =
      params.mode.toUpperCase() === 'CASH'
        ? SYSTEM_ACCOUNT_CODES.CASH
        : SYSTEM_ACCOUNT_CODES.BANK;
    const partyCode =
      params.direction === 'IN'
        ? SYSTEM_ACCOUNT_CODES.AR
        : SYSTEM_ACCOUNT_CODES.AP;

    const acc = await this.resolveSystemAccountsInTx(tx, params.businessId, [
      cashOrBankCode,
      partyCode,
    ]);

    const lines: JournalLineInput[] =
      params.direction === 'IN'
        ? [
            {
              accountId: acc.get(cashOrBankCode)!,
              debit: amount,
              credit: ZERO,
              description: `Receipt ${params.referenceNumber} (${params.mode})`,
            },
            {
              accountId: acc.get(partyCode)!,
              debit: ZERO,
              credit: amount,
              description: `Customer receipt ${params.referenceNumber}`,
            },
          ]
        : [
            {
              accountId: acc.get(partyCode)!,
              debit: amount,
              credit: ZERO,
              description: `Supplier payout ${params.referenceNumber}`,
            },
            {
              accountId: acc.get(cashOrBankCode)!,
              debit: ZERO,
              credit: amount,
              description: `Payout ${params.referenceNumber} (${params.mode})`,
            },
          ];

    return this.postJournalInTx(tx, {
      businessId: params.businessId,
      branchId: params.branchId,
      entryDate: params.entryDate ?? new Date(),
      description: `${params.direction === 'IN' ? 'Payment Receipt' : 'Supplier Payout'} ${params.referenceNumber}${params.partyName ? ` - ${params.partyName}` : ''}`,
      sourceType:
        params.direction === 'IN'
          ? JournalSourceType.PAYMENT_RECEIPT
          : JournalSourceType.PAYMENT_PAYOUT,
      sourceId: params.paymentId,
      sourceReference: params.referenceNumber,
      actorUserId: params.actorUserId,
      lines,
    });
  }

  async reversePaymentInTx(
    tx: Prisma.TransactionClient,
    params: {
      businessId: string;
      paymentId: string;
      direction: 'IN' | 'OUT';
      referenceNumber?: string;
      actorUserId?: string | null;
      reason?: string;
      reversalDate?: Date;
    },
  ) {
    return this.reverseJournalBySourceInTx(tx, {
      businessId: params.businessId,
      sourceType:
        params.direction === 'IN'
          ? JournalSourceType.PAYMENT_RECEIPT
          : JournalSourceType.PAYMENT_PAYOUT,
      sourceId: params.paymentId,
      reversalSourceType: JournalSourceType.PAYMENT_CANCEL,
      reversalSourceId: params.paymentId,
      sourceReference: params.referenceNumber ?? null,
      reason: params.reason ?? 'Payment cancelled',
      reversalDate: params.reversalDate,
      actorUserId: params.actorUserId,
    });
  }

  async postPurchaseBillInTx(
    tx: Prisma.TransactionClient,
    params: PostPurchaseBillParams,
  ) {
    const total = roundMoney(params.totalAmount);
    if (total.lte(ZERO)) {
      return null;
    }

    const cgst = roundMoney(params.cgstAmount ?? 0);
    const sgst = roundMoney(params.sgstAmount ?? 0);
    const igst = roundMoney(params.igstAmount ?? 0);
    const inventoryAmount = roundMoney(total.sub(cgst).sub(sgst).sub(igst));

    const codesToResolve: string[] = [
      SYSTEM_ACCOUNT_CODES.INVENTORY,
      SYSTEM_ACCOUNT_CODES.AP,
    ];
    if (cgst.gt(ZERO)) codesToResolve.push(SYSTEM_ACCOUNT_CODES.INPUT_CGST);
    if (sgst.gt(ZERO)) codesToResolve.push(SYSTEM_ACCOUNT_CODES.INPUT_SGST);
    if (igst.gt(ZERO)) codesToResolve.push(SYSTEM_ACCOUNT_CODES.INPUT_IGST);

    const acc = await this.resolveSystemAccountsInTx(
      tx,
      params.businessId,
      codesToResolve,
    );

    const lines: JournalLineInput[] = [];
    if (inventoryAmount.gt(ZERO)) {
      lines.push({
        accountId: acc.get(SYSTEM_ACCOUNT_CODES.INVENTORY)!,
        debit: inventoryAmount,
        credit: ZERO,
        description: `Inventory purchase ${params.billNumber}`,
      });
    }
    if (cgst.gt(ZERO)) {
      lines.push({
        accountId: acc.get(SYSTEM_ACCOUNT_CODES.INPUT_CGST)!,
        debit: cgst,
        credit: ZERO,
        description: `Input CGST ${params.billNumber}`,
      });
    }
    if (sgst.gt(ZERO)) {
      lines.push({
        accountId: acc.get(SYSTEM_ACCOUNT_CODES.INPUT_SGST)!,
        debit: sgst,
        credit: ZERO,
        description: `Input SGST ${params.billNumber}`,
      });
    }
    if (igst.gt(ZERO)) {
      lines.push({
        accountId: acc.get(SYSTEM_ACCOUNT_CODES.INPUT_IGST)!,
        debit: igst,
        credit: ZERO,
        description: `Input IGST ${params.billNumber}`,
      });
    }

    lines.push({
      accountId: acc.get(SYSTEM_ACCOUNT_CODES.AP)!,
      debit: ZERO,
      credit: total,
      description: `Purchase bill ${params.billNumber}`,
    });

    return this.postJournalInTx(tx, {
      businessId: params.businessId,
      branchId: params.branchId,
      entryDate: params.entryDate ?? new Date(),
      description: `Purchase Bill ${params.billNumber}${params.supplierName ? ` - ${params.supplierName}` : ''}`,
      sourceType: JournalSourceType.PURCHASE_BILL,
      sourceId: params.billId,
      sourceReference: params.billNumber,
      actorUserId: params.actorUserId,
      lines,
    });
  }

  async reversePurchaseBillInTx(
    tx: Prisma.TransactionClient,
    params: {
      businessId: string;
      billId: string;
      billNumber?: string;
      actorUserId?: string | null;
      reason?: string;
      reversalDate?: Date;
    },
  ) {
    return this.reverseJournalBySourceInTx(tx, {
      businessId: params.businessId,
      sourceType: JournalSourceType.PURCHASE_BILL,
      sourceId: params.billId,
      reversalSourceType: JournalSourceType.PURCHASE_BILL_CANCEL,
      reversalSourceId: params.billId,
      sourceReference: params.billNumber ?? null,
      reason: params.reason ?? 'Purchase bill cancelled',
      reversalDate: params.reversalDate,
      actorUserId: params.actorUserId,
    });
  }

  private mapExpenseCategoryToSystemCode(category: string): string {
    const normalized = category.trim().toUpperCase();
    if (
      normalized.includes('SALARY') ||
      normalized.includes('SALARIES') ||
      normalized.includes('WAGE') ||
      normalized.includes('PAYROLL')
    ) {
      return SYSTEM_ACCOUNT_CODES.SALARIES;
    }
    if (normalized.includes('RENT') || normalized.includes('LEASE')) {
      return SYSTEM_ACCOUNT_CODES.RENT;
    }
    if (
      normalized.includes('UTILITY') ||
      normalized.includes('UTILITIES') ||
      normalized.includes('ELECTRIC') ||
      normalized.includes('WATER') ||
      normalized.includes('INTERNET') ||
      normalized.includes('TELECOM')
    ) {
      return SYSTEM_ACCOUNT_CODES.UTILITIES;
    }
    if (
      normalized.includes('PURCHASE') ||
      normalized.includes('FREIGHT') ||
      normalized.includes('SHIPPING')
    ) {
      return SYSTEM_ACCOUNT_CODES.PURCHASE_EXPENSES;
    }
    if (
      normalized.includes('OPERATING') ||
      normalized.includes('OFFICE') ||
      normalized.includes('SUPPLIES') ||
      normalized.includes('MARKETING') ||
      normalized.includes('TRAVEL') ||
      normalized.includes('REPAIR') ||
      normalized.includes('MAINTENANCE')
    ) {
      return SYSTEM_ACCOUNT_CODES.OPERATING_EXPENSES;
    }
    return SYSTEM_ACCOUNT_CODES.OTHER_EXPENSES;
  }

  async postExpenseInTx(
    tx: Prisma.TransactionClient,
    params: PostExpenseParams,
  ) {
    const amount = roundMoney(params.amount);
    if (amount.lte(ZERO)) {
      return null;
    }

    const expenseAccountCode = this.mapExpenseCategoryToSystemCode(
      params.category,
    );
    const paymentAccountCode =
      params.isPettyCash || params.paymentMode.toUpperCase() === 'CASH'
        ? SYSTEM_ACCOUNT_CODES.CASH
        : SYSTEM_ACCOUNT_CODES.BANK;

    const acc = await this.resolveSystemAccountsInTx(tx, params.businessId, [
      expenseAccountCode,
      paymentAccountCode,
    ]);

    return this.postJournalInTx(tx, {
      businessId: params.businessId,
      branchId: params.branchId,
      entryDate: params.entryDate ?? new Date(),
      description: `Expense ${params.referenceNumber}: ${params.title}`,
      sourceType: JournalSourceType.EXPENSE,
      sourceId: params.expenseId,
      sourceReference: params.referenceNumber,
      actorUserId: params.actorUserId,
      lines: [
        {
          accountId: acc.get(expenseAccountCode)!,
          debit: amount,
          credit: ZERO,
          description: `${params.category} - ${params.title}`,
        },
        {
          accountId: acc.get(paymentAccountCode)!,
          debit: ZERO,
          credit: amount,
          description: `Paid via ${params.paymentMode}`,
        },
      ],
    });
  }

  async reverseExpenseInTx(
    tx: Prisma.TransactionClient,
    params: {
      businessId: string;
      expenseId: string;
      referenceNumber?: string;
      actorUserId?: string | null;
      reason?: string;
      reversalDate?: Date;
    },
  ) {
    return this.reverseJournalBySourceInTx(tx, {
      businessId: params.businessId,
      sourceType: JournalSourceType.EXPENSE,
      sourceId: params.expenseId,
      reversalSourceType: JournalSourceType.EXPENSE_CANCEL,
      reversalSourceId: params.expenseId,
      sourceReference: params.referenceNumber ?? null,
      reason: params.reason ?? 'Expense cancelled',
      reversalDate: params.reversalDate,
      actorUserId: params.actorUserId,
    });
  }

  async postSalesReturnInTx(
    tx: Prisma.TransactionClient,
    params: PostSalesReturnParams,
  ) {
    const total = roundMoney(params.totalAmount);
    if (total.lte(ZERO)) {
      return null;
    }

    const cgst = roundMoney(params.cgstAmount ?? 0);
    const sgst = roundMoney(params.sgstAmount ?? 0);
    const igst = roundMoney(params.igstAmount ?? 0);
    const restockCost = roundMoney(params.restockCostAmount ?? 0);
    const returnSubtotal = roundMoney(total.sub(cgst).sub(sgst).sub(igst));

    const codesToResolve: string[] = [
      SYSTEM_ACCOUNT_CODES.SALES_RETURNS,
      SYSTEM_ACCOUNT_CODES.AR,
    ];
    if (cgst.gt(ZERO)) codesToResolve.push(SYSTEM_ACCOUNT_CODES.OUTPUT_CGST);
    if (sgst.gt(ZERO)) codesToResolve.push(SYSTEM_ACCOUNT_CODES.OUTPUT_SGST);
    if (igst.gt(ZERO)) codesToResolve.push(SYSTEM_ACCOUNT_CODES.OUTPUT_IGST);
    if (restockCost.gt(ZERO)) {
      codesToResolve.push(
        SYSTEM_ACCOUNT_CODES.INVENTORY,
        SYSTEM_ACCOUNT_CODES.COGS,
      );
    }

    const acc = await this.resolveSystemAccountsInTx(
      tx,
      params.businessId,
      codesToResolve,
    );

    const lines: JournalLineInput[] = [];
    if (returnSubtotal.gt(ZERO)) {
      lines.push({
        accountId: acc.get(SYSTEM_ACCOUNT_CODES.SALES_RETURNS)!,
        debit: returnSubtotal,
        credit: ZERO,
        description: `Sales return ${params.returnNumber}`,
      });
    }
    if (cgst.gt(ZERO)) {
      lines.push({
        accountId: acc.get(SYSTEM_ACCOUNT_CODES.OUTPUT_CGST)!,
        debit: cgst,
        credit: ZERO,
        description: `Output CGST reversal ${params.returnNumber}`,
      });
    }
    if (sgst.gt(ZERO)) {
      lines.push({
        accountId: acc.get(SYSTEM_ACCOUNT_CODES.OUTPUT_SGST)!,
        debit: sgst,
        credit: ZERO,
        description: `Output SGST reversal ${params.returnNumber}`,
      });
    }
    if (igst.gt(ZERO)) {
      lines.push({
        accountId: acc.get(SYSTEM_ACCOUNT_CODES.OUTPUT_IGST)!,
        debit: igst,
        credit: ZERO,
        description: `Output IGST reversal ${params.returnNumber}`,
      });
    }

    lines.push({
      accountId: acc.get(SYSTEM_ACCOUNT_CODES.AR)!,
      debit: ZERO,
      credit: total,
      description: `Credit note ${params.returnNumber}`,
    });

    if (restockCost.gt(ZERO)) {
      lines.push(
        {
          accountId: acc.get(SYSTEM_ACCOUNT_CODES.INVENTORY)!,
          debit: restockCost,
          credit: ZERO,
          description: `Restocked inventory ${params.returnNumber}`,
        },
        {
          accountId: acc.get(SYSTEM_ACCOUNT_CODES.COGS)!,
          debit: ZERO,
          credit: restockCost,
          description: `COGS reversal ${params.returnNumber}`,
        },
      );
    }

    return this.postJournalInTx(tx, {
      businessId: params.businessId,
      branchId: params.branchId,
      entryDate: params.entryDate ?? new Date(),
      description: `Sales Return ${params.returnNumber}`,
      sourceType: JournalSourceType.SALES_RETURN,
      sourceId: params.salesReturnId,
      sourceReference: params.returnNumber,
      actorUserId: params.actorUserId,
      lines,
    });
  }

  async reverseSalesReturnInTx(
    tx: Prisma.TransactionClient,
    params: {
      businessId: string;
      salesReturnId: string;
      returnNumber?: string;
      actorUserId?: string | null;
      reason?: string;
      reversalDate?: Date;
    },
  ) {
    return this.reverseJournalBySourceInTx(tx, {
      businessId: params.businessId,
      sourceType: JournalSourceType.SALES_RETURN,
      sourceId: params.salesReturnId,
      reversalSourceType: JournalSourceType.SALES_RETURN_CANCEL,
      reversalSourceId: params.salesReturnId,
      sourceReference: params.returnNumber ?? null,
      reason: params.reason ?? 'Sales return cancelled',
      reversalDate: params.reversalDate,
      actorUserId: params.actorUserId,
    });
  }

  async postPurchaseReturnInTx(
    tx: Prisma.TransactionClient,
    params: PostPurchaseReturnParams,
  ) {
    const total = roundMoney(params.totalAmount);
    if (total.lte(ZERO)) {
      return null;
    }

    const cgst = roundMoney(params.cgstAmount ?? 0);
    const sgst = roundMoney(params.sgstAmount ?? 0);
    const igst = roundMoney(params.igstAmount ?? 0);
    const inventoryAmount = roundMoney(total.sub(cgst).sub(sgst).sub(igst));

    const codesToResolve: string[] = [
      SYSTEM_ACCOUNT_CODES.AP,
      SYSTEM_ACCOUNT_CODES.INVENTORY,
    ];
    if (cgst.gt(ZERO)) codesToResolve.push(SYSTEM_ACCOUNT_CODES.INPUT_CGST);
    if (sgst.gt(ZERO)) codesToResolve.push(SYSTEM_ACCOUNT_CODES.INPUT_SGST);
    if (igst.gt(ZERO)) codesToResolve.push(SYSTEM_ACCOUNT_CODES.INPUT_IGST);

    const acc = await this.resolveSystemAccountsInTx(
      tx,
      params.businessId,
      codesToResolve,
    );

    const lines: JournalLineInput[] = [
      {
        accountId: acc.get(SYSTEM_ACCOUNT_CODES.AP)!,
        debit: total,
        credit: ZERO,
        description: `Debit note ${params.returnNumber}`,
      },
    ];

    if (inventoryAmount.gt(ZERO)) {
      lines.push({
        accountId: acc.get(SYSTEM_ACCOUNT_CODES.INVENTORY)!,
        debit: ZERO,
        credit: inventoryAmount,
        description: `Inventory returned ${params.returnNumber}`,
      });
    }
    if (cgst.gt(ZERO)) {
      lines.push({
        accountId: acc.get(SYSTEM_ACCOUNT_CODES.INPUT_CGST)!,
        debit: ZERO,
        credit: cgst,
        description: `Input CGST reversal ${params.returnNumber}`,
      });
    }
    if (sgst.gt(ZERO)) {
      lines.push({
        accountId: acc.get(SYSTEM_ACCOUNT_CODES.INPUT_SGST)!,
        debit: ZERO,
        credit: sgst,
        description: `Input SGST reversal ${params.returnNumber}`,
      });
    }
    if (igst.gt(ZERO)) {
      lines.push({
        accountId: acc.get(SYSTEM_ACCOUNT_CODES.INPUT_IGST)!,
        debit: ZERO,
        credit: igst,
        description: `Input IGST reversal ${params.returnNumber}`,
      });
    }

    return this.postJournalInTx(tx, {
      businessId: params.businessId,
      branchId: params.branchId,
      entryDate: params.entryDate ?? new Date(),
      description: `Purchase Return ${params.returnNumber}`,
      sourceType: JournalSourceType.PURCHASE_RETURN,
      sourceId: params.purchaseReturnId,
      sourceReference: params.returnNumber,
      actorUserId: params.actorUserId,
      lines,
    });
  }

  async reversePurchaseReturnInTx(
    tx: Prisma.TransactionClient,
    params: {
      businessId: string;
      purchaseReturnId: string;
      returnNumber?: string;
      actorUserId?: string | null;
      reason?: string;
      reversalDate?: Date;
    },
  ) {
    return this.reverseJournalBySourceInTx(tx, {
      businessId: params.businessId,
      sourceType: JournalSourceType.PURCHASE_RETURN,
      sourceId: params.purchaseReturnId,
      reversalSourceType: JournalSourceType.PURCHASE_RETURN_CANCEL,
      reversalSourceId: params.purchaseReturnId,
      sourceReference: params.returnNumber ?? null,
      reason: params.reason ?? 'Purchase return cancelled',
      reversalDate: params.reversalDate,
      actorUserId: params.actorUserId,
    });
  }

  // --- Chart of Accounts CRUD ---

  async getAccounts(businessId: string, query: ListAccountsQuery) {
    const where: Prisma.AccountWhereInput = {
      businessId,
      ...(query.category ? { category: query.category } : {}),
      ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
      ...(query.search
        ? {
            OR: [
              { code: { contains: query.search, mode: 'insensitive' } },
              { name: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const accounts = await this.prisma.account.findMany({
      where,
      orderBy: [{ code: 'asc' }],
    });

    if (!query.includeBalances) {
      return accounts;
    }

    const aggregates = await this.prisma.journalEntryLine.groupBy({
      by: ['accountId'],
      where: {
        businessId,
        journalEntry: {
          status: { in: [JournalStatus.POSTED, JournalStatus.REVERSED] },
        },
      },
      _sum: {
        debit: true,
        credit: true,
      },
    });

    const aggMap = new Map(
      aggregates.map((a) => [
        a.accountId,
        {
          debit: roundMoney(a._sum.debit ?? 0),
          credit: roundMoney(a._sum.credit ?? 0),
        },
      ]),
    );

    return accounts.map((acc) => {
      const totals = aggMap.get(acc.id) ?? { debit: ZERO, credit: ZERO };
      const signedBalance = computeSignedAccountBalance(
        acc.category,
        acc.normalBalance,
        totals.debit,
        totals.credit,
      );
      return {
        ...acc,
        debitTotal: formatMoney(totals.debit),
        creditTotal: formatMoney(totals.credit),
        balance: formatMoney(signedBalance),
      };
    });
  }

  async createAccount(
    businessId: string,
    actorUserId: string,
    input: CreateAccountInput,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const existingCode = await tx.account.findUnique({
        where: {
          businessId_code: {
            businessId,
            code: input.code,
          },
        },
        select: { id: true },
      });

      if (existingCode) {
        throw new ConflictException(
          `Account code "${input.code}" already exists`,
        );
      }

      if (input.parentId) {
        const parent = await tx.account.findFirst({
          where: { id: input.parentId, businessId },
          select: { id: true },
        });
        if (!parent) {
          throw new NotFoundException('Parent account not found');
        }
      }

      const normalBalance =
        input.normalBalance ??
        getDefaultNormalBalanceForCategory(input.category);

      const account = await tx.account.create({
        data: {
          businessId,
          code: input.code,
          name: input.name,
          category: input.category,
          subType: input.subType ?? null,
          normalBalance,
          parentId: input.parentId ?? null,
          description: input.description ?? null,
          isSystem: false,
          isActive: input.isActive ?? true,
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'ACCOUNT_CREATED',
          entityType: 'Account',
          entityId: account.id,
          payload: {
            code: account.code,
            name: account.name,
            category: account.category,
            normalBalance: account.normalBalance,
          },
        },
      });

      return account;
    });
  }

  async updateAccount(
    businessId: string,
    accountId: string,
    actorUserId: string,
    input: UpdateAccountInput,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.account.findFirst({
        where: { id: accountId, businessId },
      });

      if (!existing) {
        throw new NotFoundException('Account not found');
      }

      if (input.parentId !== undefined && input.parentId !== null) {
        if (input.parentId === accountId) {
          throw new BadRequestException('An account cannot be its own parent');
        }
        const parent = await tx.account.findFirst({
          where: { id: input.parentId, businessId },
          select: { id: true },
        });
        if (!parent) {
          throw new NotFoundException('Parent account not found');
        }
      }

      const updated = await tx.account.update({
        where: { id: accountId },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.subType !== undefined ? { subType: input.subType } : {}),
          ...(input.parentId !== undefined
            ? { parentId: input.parentId }
            : {}),
          ...(input.description !== undefined
            ? { description: input.description }
            : {}),
          ...(input.isActive !== undefined
            ? { isActive: input.isActive }
            : {}),
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'ACCOUNT_UPDATED',
          entityType: 'Account',
          entityId: accountId,
          payload: input,
        },
      });

      return updated;
    });
  }

  async deleteAccount(
    businessId: string,
    accountId: string,
    actorUserId: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.account.findFirst({
        where: { id: accountId, businessId },
        include: {
          _count: {
            select: {
              journalLines: true,
              children: true,
            },
          },
        },
      });

      if (!existing) {
        throw new NotFoundException('Account not found');
      }

      if (existing.isSystem) {
        throw new BadRequestException(
          'System accounts cannot be deleted; deactivate instead if unused',
        );
      }

      if (existing._count.journalLines > 0) {
        throw new BadRequestException(
          'Cannot delete account with existing journal entry lines',
        );
      }

      if (existing._count.children > 0) {
        throw new BadRequestException(
          'Cannot delete account that has child accounts',
        );
      }

      await tx.account.delete({
        where: { id: accountId },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'ACCOUNT_DELETED',
          entityType: 'Account',
          entityId: accountId,
          payload: {
            code: existing.code,
            name: existing.name,
          },
        },
      });

      return { deleted: true, id: accountId };
    });
  }

  // --- Journal Endpoints ---

  async getJournals(businessId: string, query: ListJournalsQuery) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.JournalEntryWhereInput = {
      businessId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.sourceType ? { sourceType: query.sourceType } : {}),
      ...(query.branchId ? { branchId: query.branchId } : {}),
      ...(query.fromDate || query.toDate
        ? {
            entryDate: {
              ...(query.fromDate ? { gte: new Date(query.fromDate) } : {}),
              ...(query.toDate ? { lte: new Date(query.toDate) } : {}),
            },
          }
        : {}),
      ...(query.search
        ? {
            OR: [
              {
                journalNumber: {
                  contains: query.search,
                  mode: 'insensitive',
                },
              },
              {
                description: { contains: query.search, mode: 'insensitive' },
              },
              {
                sourceReference: {
                  contains: query.search,
                  mode: 'insensitive',
                },
              },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.journalEntry.findMany({
        where,
        include: {
          lines: {
            include: {
              account: {
                select: {
                  id: true,
                  code: true,
                  name: true,
                  category: true,
                  normalBalance: true,
                },
              },
            },
            orderBy: { lineNumber: 'asc' },
          },
        },
        orderBy: [{ entryDate: 'desc' }, { createdAt: 'desc' }],
        skip,
        take: limit,
      }),
      this.prisma.journalEntry.count({ where }),
    ]);

    return {
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async getJournalById(businessId: string, journalId: string) {
    const entry = await this.prisma.journalEntry.findFirst({
      where: { id: journalId, businessId },
      include: {
        lines: {
          include: {
            account: {
              select: {
                id: true,
                code: true,
                name: true,
                category: true,
                normalBalance: true,
              },
            },
          },
          orderBy: { lineNumber: 'asc' },
        },
      },
    });

    if (!entry) {
      throw new NotFoundException('Journal entry not found');
    }

    return entry;
  }

  async createManualJournal(
    businessId: string,
    actorUserId: string,
    input: CreateJournalInput,
  ) {
    return this.prisma.$transaction((tx) =>
      this.postJournalInTx(tx, {
        businessId,
        branchId: input.branchId ?? null,
        entryDate: input.entryDate ? new Date(input.entryDate) : new Date(),
        description: input.description,
        sourceType: JournalSourceType.MANUAL,
        sourceReference: input.sourceReference ?? null,
        status:
          input.postImmediately === false
            ? JournalStatus.DRAFT
            : JournalStatus.POSTED,
        actorUserId,
        lines: input.lines,
      }),
    );
  }

  async postDraftJournal(
    businessId: string,
    journalId: string,
    actorUserId: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const entry = await tx.journalEntry.findFirst({
        where: { id: journalId, businessId },
        include: { lines: true },
      });

      if (!entry) {
        throw new NotFoundException('Journal entry not found');
      }

      if (entry.status !== JournalStatus.DRAFT) {
        throw new BadRequestException(
          `Only DRAFT journals can be posted (current status: ${entry.status})`,
        );
      }

      validateBalancedJournalLines(
        entry.lines.map((l) => ({
          accountId: l.accountId,
          debit: l.debit,
          credit: l.credit,
          description: l.description,
        })),
      );

      const posted = await tx.journalEntry.update({
        where: { id: entry.id },
        data: {
          status: JournalStatus.POSTED,
          postedAt: new Date(),
          postedByUserId: actorUserId,
        },
        include: {
          lines: {
            include: {
              account: {
                select: {
                  id: true,
                  code: true,
                  name: true,
                  category: true,
                  normalBalance: true,
                },
              },
            },
            orderBy: { lineNumber: 'asc' },
          },
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'JOURNAL_POSTED',
          entityType: 'JournalEntry',
          entityId: entry.id,
          payload: {
            journalNumber: entry.journalNumber,
            totalDebit: formatMoney(entry.totalDebit),
            totalCredit: formatMoney(entry.totalCredit),
          },
        },
      });

      return posted;
    });
  }

  async reverseJournalById(
    businessId: string,
    journalId: string,
    actorUserId: string,
    input: ReverseJournalInput,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const original = await tx.journalEntry.findFirst({
        where: { id: journalId, businessId },
        include: { lines: { orderBy: { lineNumber: 'asc' } } },
      });

      if (!original) {
        throw new NotFoundException('Journal entry not found');
      }

      if (original.status === JournalStatus.REVERSED) {
        throw new ConflictException(
          `Journal ${original.journalNumber} is already reversed`,
        );
      }

      if (original.status !== JournalStatus.POSTED) {
        throw new BadRequestException(
          `Only POSTED journals can be reversed (current status: ${original.status})`,
        );
      }

      const reversal = await this.postJournalInTx(tx, {
        businessId,
        branchId: original.branchId,
        entryDate: input.reversalDate
          ? new Date(input.reversalDate)
          : new Date(),
        description: `Reversal of ${original.journalNumber}: ${input.reason}`,
        sourceType: JournalSourceType.JOURNAL_REVERSAL,
        sourceId: original.id,
        sourceReference: original.journalNumber,
        status: JournalStatus.POSTED,
        actorUserId,
        reversedEntryId: original.id,
        reversalReason: input.reason,
        lines: original.lines.map((line) => ({
          accountId: line.accountId,
          debit: line.credit,
          credit: line.debit,
          description: line.description
            ? `Reversal: ${line.description}`
            : `Reversal of ${original.journalNumber}`,
        })),
      });

      await tx.journalEntry.update({
        where: { id: original.id },
        data: {
          status: JournalStatus.REVERSED,
          reversalReason: input.reason,
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'JOURNAL_REVERSED',
          entityType: 'JournalEntry',
          entityId: original.id,
          payload: {
            originalJournalNumber: original.journalNumber,
            reversalJournalId: reversal.id,
            reversalJournalNumber: reversal.journalNumber,
            reason: input.reason,
          },
        },
      });

      return reversal;
    });
  }

  // --- Opening Balances ---

  async createOpeningBalances(
    businessId: string,
    actorUserId: string,
    input: CreateOpeningBalancesInput,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.journalEntry.findFirst({
        where: {
          businessId,
          sourceType: JournalSourceType.OPENING_BALANCE,
          status: JournalStatus.POSTED,
        },
        select: { id: true, journalNumber: true },
      });

      if (existing) {
        throw new ConflictException(
          `An active opening balance journal already exists (${existing.journalNumber})`,
        );
      }

      const entryDate = input.entryDate
        ? new Date(input.entryDate)
        : getIndianFinancialYearRange().startDate;

      return this.postJournalInTx(tx, {
        businessId,
        entryDate,
        description: input.description ?? 'Opening Balances',
        sourceType: JournalSourceType.OPENING_BALANCE,
        sourceId: `OPENING-${getIndianFiscalYear(entryDate)}-${Date.now()}`,
        sourceReference: 'OPENING_BALANCE',
        status: JournalStatus.POSTED,
        actorUserId,
        lines: input.lines,
      });
    });
  }

  // --- Date Range Helper ---

  private resolveDateRange(params: {
    fromDate?: string;
    toDate?: string;
    asOfDate?: string;
    fy?: string;
  }) {
    if (params.fy) {
      const fyRange = getIndianFinancialYearRange(params.fy);
      return {
        fiscalYear: fyRange.fiscalYear,
        startDate: params.fromDate
          ? new Date(params.fromDate)
          : fyRange.startDate,
        endDate: params.asOfDate
          ? new Date(params.asOfDate)
          : params.toDate
            ? new Date(params.toDate)
            : fyRange.endDate,
      };
    }

    const currentFy = getIndianFinancialYearRange();
    const startDate = params.fromDate
      ? new Date(params.fromDate)
      : currentFy.startDate;
    const endDate = params.asOfDate
      ? new Date(params.asOfDate)
      : params.toDate
        ? new Date(params.toDate)
        : currentFy.endDate;

    return {
      fiscalYear: getIndianFiscalYear(startDate),
      startDate,
      endDate,
    };
  }

  // --- Financial Reports ---

  async getLedger(businessId: string, query: LedgerQuery) {
    const account = await this.prisma.account.findFirst({
      where: { id: query.accountId, businessId },
    });

    if (!account) {
      throw new NotFoundException('Account not found');
    }

    const { fiscalYear, startDate, endDate } = this.resolveDateRange({
      fromDate: query.fromDate,
      toDate: query.toDate,
      fy: query.fy,
    });

    const branchFilter = query.branchId ? { branchId: query.branchId } : {};

    const openingAgg = await this.prisma.journalEntryLine.aggregate({
      where: {
        businessId,
        accountId: account.id,
        journalEntry: {
          status: { in: [JournalStatus.POSTED, JournalStatus.REVERSED] },
          entryDate: { lt: startDate },
          ...branchFilter,
        },
      },
      _sum: { debit: true, credit: true },
    });

    const openingDebit = roundMoney(openingAgg._sum.debit ?? 0);
    const openingCredit = roundMoney(openingAgg._sum.credit ?? 0);
    const openingBalance = computeSignedAccountBalance(
      account.category,
      account.normalBalance,
      openingDebit,
      openingCredit,
    );

    const lines = await this.prisma.journalEntryLine.findMany({
      where: {
        businessId,
        accountId: account.id,
        journalEntry: {
          status: { in: [JournalStatus.POSTED, JournalStatus.REVERSED] },
          entryDate: { gte: startDate, lte: endDate },
          ...branchFilter,
        },
      },
      include: {
        journalEntry: {
          select: {
            id: true,
            journalNumber: true,
            entryDate: true,
            sourceType: true,
            sourceId: true,
            sourceReference: true,
            description: true,
            branchId: true,
          },
        },
      },
      orderBy: [
        { journalEntry: { entryDate: 'asc' } },
        { journalEntry: { createdAt: 'asc' } },
        { lineNumber: 'asc' },
      ],
    });

    let running = openingBalance;
    let periodDebit = ZERO;
    let periodCredit = ZERO;

    const allEntries = lines.map((line) => {
      const debit = roundMoney(line.debit);
      const credit = roundMoney(line.credit);
      periodDebit = roundMoney(periodDebit.add(debit));
      periodCredit = roundMoney(periodCredit.add(credit));

      const delta = computeSignedAccountBalance(
        account.category,
        account.normalBalance,
        debit,
        credit,
      );
      running = roundMoney(running.add(delta));

      return {
        lineId: line.id,
        journalEntryId: line.journalEntry.id,
        journalNumber: line.journalEntry.journalNumber,
        entryDate: line.journalEntry.entryDate,
        sourceType: line.journalEntry.sourceType,
        sourceId: line.journalEntry.sourceId,
        sourceReference: line.journalEntry.sourceReference,
        description: line.description ?? line.journalEntry.description,
        debit: formatMoney(debit),
        credit: formatMoney(credit),
        runningBalance: formatMoney(running),
      };
    });

    const page = query.page ?? 1;
    const limit = query.limit ?? 50;
    const skip = (page - 1) * limit;
    const pagedEntries = allEntries.slice(skip, skip + limit);

    return {
      account: {
        id: account.id,
        code: account.code,
        name: account.name,
        category: account.category,
        normalBalance: account.normalBalance,
      },
      period: {
        fiscalYear,
        fromDate: startDate,
        toDate: endDate,
      },
      openingBalance: formatMoney(openingBalance),
      periodDebit: formatMoney(periodDebit),
      periodCredit: formatMoney(periodCredit),
      closingBalance: formatMoney(running),
      entries: pagedEntries,
      pagination: {
        page,
        limit,
        total: allEntries.length,
        totalPages: Math.max(1, Math.ceil(allEntries.length / limit)),
      },
    };
  }

  async getTrialBalance(businessId: string, query: TrialBalanceQuery) {
    const { fiscalYear, startDate, endDate } = this.resolveDateRange({
      fromDate: query.fromDate,
      toDate: query.toDate,
      asOfDate: query.asOfDate,
      fy: query.fy,
    });

    const branchFilter = query.branchId ? { branchId: query.branchId } : {};

    const [accounts, openingGroups, periodGroups] = await Promise.all([
      this.prisma.account.findMany({
        where: { businessId },
        orderBy: [{ code: 'asc' }],
      }),
      this.prisma.journalEntryLine.groupBy({
        by: ['accountId'],
        where: {
          businessId,
          journalEntry: {
            status: { in: [JournalStatus.POSTED, JournalStatus.REVERSED] },
            entryDate: { lt: startDate },
            ...branchFilter,
          },
        },
        _sum: { debit: true, credit: true },
      }),
      this.prisma.journalEntryLine.groupBy({
        by: ['accountId'],
        where: {
          businessId,
          journalEntry: {
            status: { in: [JournalStatus.POSTED, JournalStatus.REVERSED] },
            entryDate: { gte: startDate, lte: endDate },
            ...branchFilter,
          },
        },
        _sum: { debit: true, credit: true },
      }),
    ]);

    const openingMap = new Map(
      openingGroups.map((g) => [
        g.accountId,
        {
          debit: roundMoney(g._sum.debit ?? 0),
          credit: roundMoney(g._sum.credit ?? 0),
        },
      ]),
    );
    const periodMap = new Map(
      periodGroups.map((g) => [
        g.accountId,
        {
          debit: roundMoney(g._sum.debit ?? 0),
          credit: roundMoney(g._sum.credit ?? 0),
        },
      ]),
    );

    let totalOpeningDebit = ZERO;
    let totalOpeningCredit = ZERO;
    let totalPeriodDebit = ZERO;
    let totalPeriodCredit = ZERO;
    let totalClosingDebit = ZERO;
    let totalClosingCredit = ZERO;

    const rows = [];
    for (const acc of accounts) {
      const open = openingMap.get(acc.id) ?? { debit: ZERO, credit: ZERO };
      const period = periodMap.get(acc.id) ?? { debit: ZERO, credit: ZERO };

      const openNet = roundMoney(open.debit.sub(open.credit));
      const openingDebit = openNet.gt(ZERO) ? openNet : ZERO;
      const openingCredit = openNet.lt(ZERO) ? openNet.abs() : ZERO;

      const cumulativeDebit = roundMoney(open.debit.add(period.debit));
      const cumulativeCredit = roundMoney(open.credit.add(period.credit));
      const closingNet = roundMoney(cumulativeDebit.sub(cumulativeCredit));
      const closingDebit = closingNet.gt(ZERO) ? closingNet : ZERO;
      const closingCredit = closingNet.lt(ZERO) ? closingNet.abs() : ZERO;

      const hasActivity =
        !openingDebit.eq(ZERO) ||
        !openingCredit.eq(ZERO) ||
        !period.debit.eq(ZERO) ||
        !period.credit.eq(ZERO) ||
        !closingDebit.eq(ZERO) ||
        !closingCredit.eq(ZERO);

      if (!query.includeZeroBalances && !hasActivity) {
        continue;
      }

      totalOpeningDebit = roundMoney(totalOpeningDebit.add(openingDebit));
      totalOpeningCredit = roundMoney(totalOpeningCredit.add(openingCredit));
      totalPeriodDebit = roundMoney(totalPeriodDebit.add(period.debit));
      totalPeriodCredit = roundMoney(totalPeriodCredit.add(period.credit));
      totalClosingDebit = roundMoney(totalClosingDebit.add(closingDebit));
      totalClosingCredit = roundMoney(totalClosingCredit.add(closingCredit));

      rows.push({
        accountId: acc.id,
        code: acc.code,
        name: acc.name,
        category: acc.category,
        normalBalance: acc.normalBalance,
        openingDebit: formatMoney(openingDebit),
        openingCredit: formatMoney(openingCredit),
        periodDebit: formatMoney(period.debit),
        periodCredit: formatMoney(period.credit),
        closingDebit: formatMoney(closingDebit),
        closingCredit: formatMoney(closingCredit),
      });
    }

    const difference = roundMoney(totalClosingDebit.sub(totalClosingCredit));

    return {
      period: {
        fiscalYear,
        fromDate: startDate,
        toDate: endDate,
      },
      rows,
      totals: {
        openingDebit: formatMoney(totalOpeningDebit),
        openingCredit: formatMoney(totalOpeningCredit),
        periodDebit: formatMoney(totalPeriodDebit),
        periodCredit: formatMoney(totalPeriodCredit),
        closingDebit: formatMoney(totalClosingDebit),
        closingCredit: formatMoney(totalClosingCredit),
      },
      difference: formatMoney(difference),
      isBalanced: difference.eq(ZERO),
    };
  }

  async getProfitAndLoss(businessId: string, query: ProfitLossQuery) {
    const { fiscalYear, startDate, endDate } = this.resolveDateRange({
      fromDate: query.fromDate,
      toDate: query.toDate,
      fy: query.fy,
    });
    const branchFilter = query.branchId ? { branchId: query.branchId } : {};

    const [accounts, lineSums] = await Promise.all([
      this.prisma.account.findMany({
        where: {
          businessId,
          category: { in: [AccountCategory.INCOME, AccountCategory.EXPENSE] },
        },
        orderBy: [{ code: 'asc' }],
      }),
      this.prisma.journalEntryLine.groupBy({
        by: ['accountId'],
        where: {
          businessId,
          journalEntry: {
            status: { in: [JournalStatus.POSTED, JournalStatus.REVERSED] },
            entryDate: { gte: startDate, lte: endDate },
            ...branchFilter,
          },
        },
        _sum: { debit: true, credit: true },
      }),
    ]);

    const sumMap = new Map(
      lineSums.map((s) => [
        s.accountId,
        {
          debit: roundMoney(s._sum.debit ?? 0),
          credit: roundMoney(s._sum.credit ?? 0),
        },
      ]),
    );

    let grossSales = ZERO;
    let salesReturns = ZERO;
    let otherIncome = ZERO;
    let cogs = ZERO;
    let totalOperatingExpenses = ZERO;
    let totalOtherExpenses = ZERO;

    const incomeAccounts: Array<{
      accountId: string;
      code: string;
      name: string;
      subType: string | null;
      amount: string;
    }> = [];
    const cogsAccounts: Array<{
      accountId: string;
      code: string;
      name: string;
      amount: string;
    }> = [];
    const operatingExpenseAccounts: Array<{
      accountId: string;
      code: string;
      name: string;
      amount: string;
    }> = [];
    const otherExpenseAccounts: Array<{
      accountId: string;
      code: string;
      name: string;
      amount: string;
    }> = [];

    for (const acc of accounts) {
      const sums = sumMap.get(acc.id) ?? { debit: ZERO, credit: ZERO };
      const signed = computeSignedAccountBalance(
        acc.category,
        acc.normalBalance,
        sums.debit,
        sums.credit,
      );

      if (acc.category === AccountCategory.INCOME) {
        if (
          acc.systemCode === SYSTEM_ACCOUNT_CODES.SALES_RETURNS ||
          acc.subType === 'CONTRA_INCOME' ||
          acc.normalBalance === NormalBalance.DEBIT
        ) {
          salesReturns = roundMoney(salesReturns.add(signed));
        } else if (
          acc.systemCode === SYSTEM_ACCOUNT_CODES.OTHER_INCOME ||
          acc.subType === 'OTHER_INCOME'
        ) {
          otherIncome = roundMoney(otherIncome.add(signed));
        } else {
          grossSales = roundMoney(grossSales.add(signed));
        }

        if (!signed.eq(ZERO)) {
          incomeAccounts.push({
            accountId: acc.id,
            code: acc.code,
            name: acc.name,
            subType: acc.subType,
            amount: formatMoney(signed),
          });
        }
      } else if (acc.category === AccountCategory.EXPENSE) {
        if (
          acc.systemCode === SYSTEM_ACCOUNT_CODES.COGS ||
          acc.subType === 'COGS'
        ) {
          cogs = roundMoney(cogs.add(signed));
          if (!signed.eq(ZERO)) {
            cogsAccounts.push({
              accountId: acc.id,
              code: acc.code,
              name: acc.name,
              amount: formatMoney(signed),
            });
          }
        } else if (
          acc.systemCode === SYSTEM_ACCOUNT_CODES.OTHER_EXPENSES ||
          acc.subType === 'OTHER_EXPENSE'
        ) {
          totalOtherExpenses = roundMoney(totalOtherExpenses.add(signed));
          if (!signed.eq(ZERO)) {
            otherExpenseAccounts.push({
              accountId: acc.id,
              code: acc.code,
              name: acc.name,
              amount: formatMoney(signed),
            });
          }
        } else {
          totalOperatingExpenses = roundMoney(
            totalOperatingExpenses.add(signed),
          );
          if (!signed.eq(ZERO)) {
            operatingExpenseAccounts.push({
              accountId: acc.id,
              code: acc.code,
              name: acc.name,
              amount: formatMoney(signed),
            });
          }
        }
      }
    }

    const netRevenue = roundMoney(grossSales.sub(salesReturns));
    const grossProfit = roundMoney(netRevenue.sub(cogs));
    const totalIncome = roundMoney(netRevenue.add(otherIncome));
    const totalExpenses = roundMoney(
      cogs.add(totalOperatingExpenses).add(totalOtherExpenses),
    );
    const netProfit = roundMoney(totalIncome.sub(totalExpenses));

    return {
      period: {
        fiscalYear,
        fromDate: startDate,
        toDate: endDate,
      },
      income: {
        grossSales: formatMoney(grossSales),
        salesReturns: formatMoney(salesReturns),
        netRevenue: formatMoney(netRevenue),
        otherIncome: formatMoney(otherIncome),
        totalIncome: formatMoney(totalIncome),
        accounts: incomeAccounts,
      },
      costOfGoodsSold: {
        total: formatMoney(cogs),
        accounts: cogsAccounts,
      },
      grossProfit: formatMoney(grossProfit),
      expenses: {
        operatingExpenses: formatMoney(totalOperatingExpenses),
        otherExpenses: formatMoney(totalOtherExpenses),
        totalExpenses: formatMoney(
          roundMoney(totalOperatingExpenses.add(totalOtherExpenses)),
        ),
        operatingAccounts: operatingExpenseAccounts,
        otherAccounts: otherExpenseAccounts,
      },
      totalExpenses: formatMoney(totalExpenses),
      netProfit: formatMoney(netProfit),
    };
  }

  async getBalanceSheet(businessId: string, query: BalanceSheetQuery) {
    const asOfDate = query.asOfDate
      ? new Date(query.asOfDate)
      : query.fy
        ? getIndianFinancialYearRange(query.fy).endDate
        : new Date();

    const branchFilter = query.branchId ? { branchId: query.branchId } : {};

    const [accounts, lineSums] = await Promise.all([
      this.prisma.account.findMany({
        where: { businessId },
        orderBy: [{ code: 'asc' }],
      }),
      this.prisma.journalEntryLine.groupBy({
        by: ['accountId'],
        where: {
          businessId,
          journalEntry: {
            status: { in: [JournalStatus.POSTED, JournalStatus.REVERSED] },
            entryDate: { lte: asOfDate },
            ...branchFilter,
          },
        },
        _sum: { debit: true, credit: true },
      }),
    ]);

    const sumMap = new Map(
      lineSums.map((s) => [
        s.accountId,
        {
          debit: roundMoney(s._sum.debit ?? 0),
          credit: roundMoney(s._sum.credit ?? 0),
        },
      ]),
    );

    const assets: Array<{
      accountId: string;
      code: string;
      name: string;
      subType: string | null;
      balance: string;
    }> = [];
    const liabilities: Array<{
      accountId: string;
      code: string;
      name: string;
      subType: string | null;
      balance: string;
    }> = [];
    const equity: Array<{
      accountId: string;
      code: string;
      name: string;
      subType: string | null;
      balance: string;
    }> = [];

    let totalAssets = ZERO;
    let totalLiabilities = ZERO;
    let totalEquityAccounts = ZERO;
    let cumulativeIncome = ZERO;
    let cumulativeExpense = ZERO;

    for (const acc of accounts) {
      const sums = sumMap.get(acc.id) ?? { debit: ZERO, credit: ZERO };
      const signed = computeSignedAccountBalance(
        acc.category,
        acc.normalBalance,
        sums.debit,
        sums.credit,
      );

      if (acc.category === AccountCategory.ASSET) {
        totalAssets = roundMoney(totalAssets.add(signed));
        if (!signed.eq(ZERO)) {
          assets.push({
            accountId: acc.id,
            code: acc.code,
            name: acc.name,
            subType: acc.subType,
            balance: formatMoney(signed),
          });
        }
      } else if (acc.category === AccountCategory.LIABILITY) {
        totalLiabilities = roundMoney(totalLiabilities.add(signed));
        if (!signed.eq(ZERO)) {
          liabilities.push({
            accountId: acc.id,
            code: acc.code,
            name: acc.name,
            subType: acc.subType,
            balance: formatMoney(signed),
          });
        }
      } else if (acc.category === AccountCategory.EQUITY) {
        totalEquityAccounts = roundMoney(totalEquityAccounts.add(signed));
        if (!signed.eq(ZERO)) {
          equity.push({
            accountId: acc.id,
            code: acc.code,
            name: acc.name,
            subType: acc.subType,
            balance: formatMoney(signed),
          });
        }
      } else if (acc.category === AccountCategory.INCOME) {
        // Contra-income (normalBalance DEBIT) reduces net income
        if (acc.normalBalance === NormalBalance.DEBIT) {
          cumulativeIncome = roundMoney(cumulativeIncome.sub(signed));
        } else {
          cumulativeIncome = roundMoney(cumulativeIncome.add(signed));
        }
      } else if (acc.category === AccountCategory.EXPENSE) {
        cumulativeExpense = roundMoney(cumulativeExpense.add(signed));
      }
    }

    const currentPeriodNetProfit = roundMoney(
      cumulativeIncome.sub(cumulativeExpense),
    );
    const totalEquity = roundMoney(
      totalEquityAccounts.add(currentPeriodNetProfit),
    );
    const totalLiabilitiesAndEquity = roundMoney(
      totalLiabilities.add(totalEquity),
    );
    const difference = roundMoney(totalAssets.sub(totalLiabilitiesAndEquity));

    return {
      asOfDate,
      fiscalYear: getIndianFiscalYear(asOfDate),
      assets: {
        total: formatMoney(totalAssets),
        accounts: assets,
      },
      liabilities: {
        total: formatMoney(totalLiabilities),
        accounts: liabilities,
      },
      equity: {
        accountsTotal: formatMoney(totalEquityAccounts),
        currentPeriodNetProfit: formatMoney(currentPeriodNetProfit),
        total: formatMoney(totalEquity),
        accounts: equity,
      },
      totalLiabilitiesAndEquity: formatMoney(totalLiabilitiesAndEquity),
      difference: formatMoney(difference),
      isBalanced: difference.eq(ZERO),
    };
  }

  async getSummary(businessId: string, query: AccountingSummaryQuery) {
    const [pnl, trialBalance, balanceSheet, accountsWithBalances, postedCount, draftCount] =
      await Promise.all([
        this.getProfitAndLoss(businessId, query),
        this.getTrialBalance(businessId, query),
        this.getBalanceSheet(businessId, {
          asOfDate: query.toDate,
          branchId: query.branchId,
        }),
        this.getAccounts(businessId, { includeBalances: true }),
        this.prisma.journalEntry.count({
          where: {
            businessId,
            status: JournalStatus.POSTED,
            ...(query.branchId ? { branchId: query.branchId } : {}),
          },
        }),
        this.prisma.journalEntry.count({
          where: {
            businessId,
            status: JournalStatus.DRAFT,
            ...(query.branchId ? { branchId: query.branchId } : {}),
          },
        }),
      ]);

    let cashBalance = ZERO;
    let bankBalance = ZERO;
    let arBalance = ZERO;
    let apBalance = ZERO;

    for (const acc of accountsWithBalances as Array<{
      systemCode: string | null;
      balance?: string;
    }>) {
      const bal = roundMoney(acc.balance ?? 0);
      if (acc.systemCode === SYSTEM_ACCOUNT_CODES.CASH) {
        cashBalance = roundMoney(cashBalance.add(bal));
      } else if (acc.systemCode === SYSTEM_ACCOUNT_CODES.BANK) {
        bankBalance = roundMoney(bankBalance.add(bal));
      } else if (acc.systemCode === SYSTEM_ACCOUNT_CODES.AR) {
        arBalance = roundMoney(arBalance.add(bal));
      } else if (acc.systemCode === SYSTEM_ACCOUNT_CODES.AP) {
        apBalance = roundMoney(apBalance.add(bal));
      }
    }

    return {
      period: pnl.period,
      cashBalance: formatMoney(cashBalance),
      bankBalance: formatMoney(bankBalance),
      cashAndBankBalance: formatMoney(roundMoney(cashBalance.add(bankBalance))),
      accountsReceivable: formatMoney(arBalance),
      accountsPayable: formatMoney(apBalance),
      netRevenue: pnl.income.netRevenue,
      totalExpenses: pnl.totalExpenses,
      netProfit: pnl.netProfit,
      totalAssets: balanceSheet.assets.total,
      totalLiabilities: balanceSheet.liabilities.total,
      totalEquity: balanceSheet.equity.total,
      totalAccounts: accountsWithBalances.length,
      postedJournalsCount: postedCount,
      draftJournalsCount: draftCount,
      isTrialBalanceBalanced: trialBalance.isBalanced,
      trialBalanceDifference: trialBalance.difference,
    };
  }
}

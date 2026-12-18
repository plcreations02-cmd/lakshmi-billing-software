import * as crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  AuditLog,
  Expense,
  ExpenseStatus,
  PaymentDirection,
  PaymentMode,
  PaymentStatus,
  PaymentTransaction,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AccountingService } from '../accounting-reports/accounting.service';
import {
  ComputedExpenseSummary,
  computeExpenseSummary,
  DEFAULT_EXPENSE_CATEGORIES,
  getIndianFiscalYear,
} from './expenses.math';
import {
  CancelExpenseInput,
  CreateExpenseInput,
  ExpenseSummaryQuery,
  ListExpensesQuery,
  ReceiptAttachmentInput,
  UpdateExpenseInput,
} from './expenses.schemas';

const ZERO = new Prisma.Decimal(0);
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

type BranchSummary = {
  id: string;
  code: string;
  name: string;
};

type ExpenseWithBranch = Expense & {
  branch: BranchSummary;
};

export interface SerializedExpensePaymentTransaction {
  id: string;
  referenceNumber: string;
  direction: PaymentDirection;
  mode: PaymentMode;
  status: PaymentStatus;
  amount: string;
  paidAt: Date;
  notes: string | null;
  createdAt: Date;
}

export interface SerializedExpenseAuditLog {
  id: string;
  action: string;
  actorUserId: string | null;
  payload: Prisma.JsonValue | null;
  createdAt: Date;
}

export interface SerializedExpenseListItem {
  id: string;
  businessId: string;
  branchId: string;
  referenceNumber: string | null;
  category: string;
  title: string;
  payeeName: string | null;
  amount: string;
  paymentMode: PaymentMode;
  status: ExpenseStatus;
  isPettyCash: boolean;
  incurredAt: Date;
  notes: string | null;
  receiptAttachment: ReceiptAttachmentInput | null;
  paymentTransactionId: string | null;
  cancelledAt: Date | null;
  cancellationReason: string | null;
  createdByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
  branch: BranchSummary;
}

export interface SerializedExpenseDetail extends SerializedExpenseListItem {
  paymentTransaction: SerializedExpensePaymentTransaction | null;
  auditLogs: SerializedExpenseAuditLog[];
}

export interface ExpenseCategoriesResponse {
  defaults: string[];
  custom: string[];
  all: string[];
}

export interface PaginatedExpensesResponse {
  items: SerializedExpenseListItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  summary: {
    totalAmount: string;
    pettyCashAmount: string;
  };
}

function formatMoney(value: Prisma.Decimal | number | string): string {
  return new Prisma.Decimal(value).toFixed(2);
}

function canonicalizeValue(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(canonicalizeValue);
  }
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>).sort()) {
    const val = (value as Record<string, unknown>)[key];
    if (val !== undefined) {
      sorted[key] = canonicalizeValue(val);
    }
  }
  return sorted;
}

function computeCreateExpenseHash(input: CreateExpenseInput): string {
  const { idempotencyKey: _ignored, ...payload } = input;
  const canonical = canonicalizeValue({ operation: 'CREATE_EXPENSE', ...payload });
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(canonical))
    .digest('hex');
}

function parseToDateFilter(value: string): Date {
  const parsed = new Date(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    parsed.setUTCHours(23, 59, 59, 999);
  }
  return parsed;
}

function parseReceiptAttachment(
  raw: Prisma.JsonValue | null,
): ReceiptAttachmentInput | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  return raw as unknown as ReceiptAttachmentInput;
}

function serializePaymentTransaction(
  tx: PaymentTransaction | null,
): SerializedExpensePaymentTransaction | null {
  if (!tx) {
    return null;
  }
  return {
    id: tx.id,
    referenceNumber: tx.referenceNumber,
    direction: tx.direction,
    mode: tx.mode,
    status: tx.status,
    amount: formatMoney(tx.amount),
    paidAt: tx.paidAt,
    notes: tx.notes,
    createdAt: tx.createdAt,
  };
}

function serializeAuditLog(log: AuditLog): SerializedExpenseAuditLog {
  return {
    id: log.id,
    action: log.action,
    actorUserId: log.actorUserId,
    payload: log.payload,
    createdAt: log.createdAt,
  };
}

function serializeExpenseListItem(
  expense: ExpenseWithBranch,
): SerializedExpenseListItem {
  return {
    id: expense.id,
    businessId: expense.businessId,
    branchId: expense.branchId,
    referenceNumber: expense.referenceNumber,
    category: expense.category,
    title: expense.title,
    payeeName: expense.payeeName,
    amount: formatMoney(expense.amount),
    paymentMode: expense.paymentMode,
    status: expense.status,
    isPettyCash: expense.isPettyCash,
    incurredAt: expense.incurredAt,
    notes: expense.notes,
    receiptAttachment: parseReceiptAttachment(expense.receiptAttachment),
    paymentTransactionId: expense.paymentTransactionId,
    cancelledAt: expense.cancelledAt,
    cancellationReason: expense.cancellationReason,
    createdByUserId: expense.createdByUserId,
    createdAt: expense.createdAt,
    updatedAt: expense.updatedAt,
    branch: expense.branch,
  };
}

function serializeExpenseDetail(
  expense: ExpenseWithBranch,
  paymentTransaction: PaymentTransaction | null,
  auditLogs: AuditLog[],
): SerializedExpenseDetail {
  return {
    ...serializeExpenseListItem(expense),
    paymentTransaction: serializePaymentTransaction(paymentTransaction),
    auditLogs: auditLogs.map(serializeAuditLog),
  };
}

const BRANCH_SELECT = {
  id: true,
  code: true,
  name: true,
} satisfies Prisma.BranchSelect;

@Injectable()
export class ExpensesService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly accountingService?: AccountingService,
  ) {}

  private async verifyBranchOwnership(
    businessId: string,
    branchId: string,
  ): Promise<void> {
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, businessId },
      select: { id: true },
    });

    if (!branch) {
      throw new ForbiddenException('Access denied for target branch');
    }
  }

  private async resolveBranch(
    tx: Prisma.TransactionClient,
    businessId: string,
    branchId?: string | null,
  ): Promise<BranchSummary> {
    if (branchId) {
      const branch = await tx.branch.findFirst({
        where: { id: branchId, businessId },
        select: BRANCH_SELECT,
      });
      if (!branch) {
        throw new ForbiddenException('Access denied for target branch');
      }
      return branch;
    }

    const defaultBranch = await tx.branch.findFirst({
      where: { businessId, isActive: true },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      select: BRANCH_SELECT,
    });

    if (!defaultBranch) {
      throw new BadRequestException('No active branch found for business');
    }

    return defaultBranch;
  }

  private async loadExpenseDetail(
    client: PrismaService | Prisma.TransactionClient,
    businessId: string,
    expense: ExpenseWithBranch,
  ): Promise<SerializedExpenseDetail> {
    const [paymentTransaction, auditLogs] = await Promise.all([
      expense.paymentTransactionId
        ? client.paymentTransaction.findFirst({
            where: { id: expense.paymentTransactionId, businessId },
          })
        : Promise.resolve(null),
      client.auditLog.findMany({
        where: {
          businessId,
          entityType: 'Expense',
          entityId: expense.id,
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    return serializeExpenseDetail(expense, paymentTransaction, auditLogs);
  }

  async getCategories(businessId: string): Promise<ExpenseCategoriesResponse> {
    const rows = await this.prisma.expense.findMany({
      where: { businessId },
      select: { category: true },
      distinct: ['category'],
      orderBy: { category: 'asc' },
    });

    const defaults = [...DEFAULT_EXPENSE_CATEGORIES];
    const defaultLower = new Set(defaults.map((c) => c.toLowerCase()));
    const seenCustom = new Set<string>();
    const custom: string[] = [];

    for (const row of rows) {
      const trimmed = row.category.trim();
      if (!trimmed) {
        continue;
      }
      const lower = trimmed.toLowerCase();
      if (!defaultLower.has(lower) && !seenCustom.has(lower)) {
        seenCustom.add(lower);
        custom.push(trimmed);
      }
    }

    return {
      defaults,
      custom,
      all: [...defaults, ...custom],
    };
  }

  async createExpense(
    businessId: string,
    actorUserId: string,
    input: CreateExpenseInput,
    headerIdempotencyKey?: string,
  ): Promise<SerializedExpenseDetail> {
    const resolvedIdempotencyKey =
      headerIdempotencyKey?.trim() || input.idempotencyKey?.trim() || undefined;
    const requestHash = computeCreateExpenseHash(input);

    if (resolvedIdempotencyKey) {
      const existingKey = await this.prisma.idempotencyKey.findUnique({
        where: {
          businessId_key: {
            businessId,
            key: resolvedIdempotencyKey,
          },
        },
      });

      if (existingKey && existingKey.expiresAt > new Date()) {
        if (existingKey.requestHash !== requestHash) {
          throw new ConflictException(
            'Idempotency key has already been used with a different request payload',
          );
        }
        if (
          existingKey.responseBody !== null &&
          existingKey.responseBody !== undefined
        ) {
          return existingKey.responseBody as unknown as SerializedExpenseDetail;
        }
      }
    }

    return this.prisma.$transaction(async (tx) => {
      if (resolvedIdempotencyKey) {
        const existingKey = await tx.idempotencyKey.findUnique({
          where: {
            businessId_key: {
              businessId,
              key: resolvedIdempotencyKey,
            },
          },
        });

        if (existingKey && existingKey.expiresAt > new Date()) {
          if (existingKey.requestHash !== requestHash) {
            throw new ConflictException(
              'Idempotency key has already been used with a different request payload',
            );
          }
          if (
            existingKey.responseBody !== null &&
            existingKey.responseBody !== undefined
          ) {
            return existingKey.responseBody as unknown as SerializedExpenseDetail;
          }
        }
      }

      const business = await tx.business.findUnique({
        where: { id: businessId },
        select: { id: true },
      });
      if (!business) {
        throw new NotFoundException('Business not found');
      }

      const branch = await this.resolveBranch(tx, businessId, input.branchId);
      const amount = new Prisma.Decimal(input.amount).toDecimalPlaces(
        2,
        Prisma.Decimal.ROUND_HALF_UP,
      );
      if (amount.lte(ZERO)) {
        throw new BadRequestException('Amount must be greater than zero');
      }

      const incurredAt = input.incurredAt
        ? new Date(input.incurredAt)
        : new Date();
      const fiscalYear = getIndianFiscalYear(incurredAt);
      const docType = input.isPettyCash ? 'PETTY_CASH' : 'EXPENSE';
      const prefix = input.isPettyCash ? 'PC-' : 'EXP-';

      const sequence = await tx.documentSequence.upsert({
        where: {
          businessId_docType_fiscalYear: {
            businessId,
            docType,
            fiscalYear,
          },
        },
        create: {
          businessId,
          branchId: branch.id,
          docType,
          prefix,
          nextNumber: 2,
          fiscalYear,
        },
        update: {
          nextNumber: { increment: 1 },
        },
      });

      const assignedSeqNumber = sequence.nextNumber - 1;
      const referenceNumber = `${sequence.prefix}${fiscalYear}-${String(assignedSeqNumber).padStart(4, '0')}`;

      const paymentTransaction = await tx.paymentTransaction.create({
        data: {
          businessId,
          branchId: branch.id,
          partyId: null,
          salesInvoiceId: null,
          purchaseBillId: null,
          referenceNumber: `PAY-${referenceNumber}`,
          direction: 'OUT',
          mode: input.paymentMode,
          status: 'POSTED',
          amount,
          unallocatedAmount: ZERO,
          paidAt: incurredAt,
          notes:
            input.notes ??
            `${input.isPettyCash ? 'Petty cash' : 'Expense'}: ${input.title}`,
          createdByUserId: actorUserId,
        },
      });

      const createdExpense = await tx.expense.create({
        data: {
          businessId,
          branchId: branch.id,
          referenceNumber,
          category: input.category,
          title: input.title,
          payeeName: input.payeeName ?? null,
          amount,
          paymentMode: input.paymentMode,
          status: 'POSTED',
          isPettyCash: input.isPettyCash,
          incurredAt,
          notes: input.notes ?? null,
          receiptAttachment: input.receiptAttachment
            ? (input.receiptAttachment as Prisma.InputJsonValue)
            : undefined,
          paymentTransactionId: paymentTransaction.id,
          createdByUserId: actorUserId,
        },
        include: {
          branch: { select: BRANCH_SELECT },
        },
      });

      if (this.accountingService) {
        await this.accountingService.postExpenseInTx(tx, {
          businessId,
          branchId: branch.id,
          expenseId: createdExpense.id,
          referenceNumber,
          category: input.category,
          title: input.title,
          amount,
          paymentMode: input.paymentMode,
          isPettyCash: input.isPettyCash,
          entryDate: incurredAt,
          actorUserId,
        });
      }

      const createdAuditLog = await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'EXPENSE_CREATED',
          entityType: 'Expense',
          entityId: createdExpense.id,
          payload: {
            referenceNumber,
            category: createdExpense.category,
            title: createdExpense.title,
            payeeName: createdExpense.payeeName,
            amount: formatMoney(amount),
            paymentMode: createdExpense.paymentMode,
            isPettyCash: createdExpense.isPettyCash,
            branchId: branch.id,
            paymentTransactionId: paymentTransaction.id,
          },
        },
      });

      const serialized = serializeExpenseDetail(
        createdExpense,
        paymentTransaction,
        [createdAuditLog],
      );

      if (resolvedIdempotencyKey) {
        const jsonSafeBody = JSON.parse(
          JSON.stringify(serialized),
        ) as Prisma.InputJsonValue;

        await tx.idempotencyKey.upsert({
          where: {
            businessId_key: {
              businessId,
              key: resolvedIdempotencyKey,
            },
          },
          create: {
            businessId,
            key: resolvedIdempotencyKey,
            requestHash,
            responseStatus: 201,
            responseBody: jsonSafeBody,
            expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS),
          },
          update: {
            requestHash,
            responseStatus: 201,
            responseBody: jsonSafeBody,
            expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS),
          },
        });
      }

      return serialized;
    });
  }

  async listExpenses(
    businessId: string,
    query: ListExpensesQuery,
  ): Promise<PaginatedExpensesResponse> {
    if (query.branchId) {
      await this.verifyBranchOwnership(businessId, query.branchId);
    }

    const where: Prisma.ExpenseWhereInput = {
      businessId,
    };

    if (query.branchId) {
      where.branchId = query.branchId;
    }

    if (query.category) {
      where.category = { equals: query.category, mode: 'insensitive' };
    }

    if (query.paymentMode) {
      where.paymentMode = query.paymentMode;
    }

    if (query.status) {
      where.status = query.status;
    }

    if (query.isPettyCash !== undefined) {
      where.isPettyCash = query.isPettyCash === 'true';
    }

    if (query.fromDate || query.toDate) {
      where.incurredAt = {
        ...(query.fromDate ? { gte: new Date(query.fromDate) } : {}),
        ...(query.toDate ? { lte: parseToDateFilter(query.toDate) } : {}),
      };
    }

    if (query.search) {
      where.OR = [
        { title: { contains: query.search, mode: 'insensitive' } },
        { category: { contains: query.search, mode: 'insensitive' } },
        { payeeName: { contains: query.search, mode: 'insensitive' } },
        { referenceNumber: { contains: query.search, mode: 'insensitive' } },
        { notes: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    const page = query.page;
    const limit = query.limit;
    const skip = (page - 1) * limit;

    const computePostedTotals = query.status !== 'CANCELLED';
    const postedWhere: Prisma.ExpenseWhereInput = {
      ...where,
      status: 'POSTED',
    };
    const postedPettyCashWhere: Prisma.ExpenseWhereInput = {
      ...postedWhere,
      isPettyCash: true,
    };

    const [items, total, totalAgg, pettyCashAgg] = await Promise.all([
      this.prisma.expense.findMany({
        where,
        include: {
          branch: { select: BRANCH_SELECT },
        },
        orderBy: [{ incurredAt: 'desc' }, { createdAt: 'desc' }],
        skip,
        take: limit,
      }),
      this.prisma.expense.count({ where }),
      computePostedTotals
        ? this.prisma.expense.aggregate({
            where: postedWhere,
            _sum: { amount: true },
          })
        : Promise.resolve({ _sum: { amount: null } }),
      computePostedTotals && query.isPettyCash !== 'false'
        ? this.prisma.expense.aggregate({
            where: postedPettyCashWhere,
            _sum: { amount: true },
          })
        : Promise.resolve({ _sum: { amount: null } }),
    ]);

    return {
      items: items.map(serializeExpenseListItem),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      summary: {
        totalAmount: formatMoney(totalAgg._sum.amount ?? ZERO),
        pettyCashAmount: formatMoney(pettyCashAgg._sum.amount ?? ZERO),
      },
    };
  }

  async getExpense(
    businessId: string,
    id: string,
  ): Promise<SerializedExpenseDetail> {
    const expense = await this.prisma.expense.findFirst({
      where: { id, businessId },
      include: {
        branch: { select: BRANCH_SELECT },
      },
    });

    if (!expense) {
      throw new NotFoundException('Expense not found');
    }

    return this.loadExpenseDetail(this.prisma, businessId, expense);
  }

  async updateExpense(
    businessId: string,
    actorUserId: string,
    id: string,
    input: UpdateExpenseInput,
  ): Promise<SerializedExpenseDetail> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.expense.findFirst({
        where: { id, businessId },
      });

      if (!existing) {
        throw new NotFoundException('Expense not found');
      }

      if (existing.status === 'CANCELLED') {
        throw new BadRequestException('Cancelled expenses cannot be edited');
      }

      const data: Prisma.ExpenseUpdateInput = {};
      const updatedFields: string[] = [];

      if (input.category !== undefined) {
        data.category = input.category;
        updatedFields.push('category');
      }
      if (input.title !== undefined) {
        data.title = input.title;
        updatedFields.push('title');
      }
      if (input.payeeName !== undefined) {
        data.payeeName = input.payeeName;
        updatedFields.push('payeeName');
      }
      if (input.incurredAt !== undefined && input.incurredAt !== null) {
        data.incurredAt = new Date(input.incurredAt);
        updatedFields.push('incurredAt');
      }
      if (input.notes !== undefined) {
        data.notes = input.notes;
        updatedFields.push('notes');
      }
      if (input.receiptAttachment !== undefined) {
        data.receiptAttachment =
          input.receiptAttachment === null
            ? Prisma.DbNull
            : (input.receiptAttachment as Prisma.InputJsonValue);
        updatedFields.push('receiptAttachment');
      }

      const updated = await tx.expense.update({
        where: { id: existing.id },
        data,
        include: {
          branch: { select: BRANCH_SELECT },
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'EXPENSE_UPDATED',
          entityType: 'Expense',
          entityId: updated.id,
          payload: {
            referenceNumber: updated.referenceNumber,
            updatedFields,
            category: updated.category,
            title: updated.title,
            payeeName: updated.payeeName,
          },
        },
      });

      return this.loadExpenseDetail(tx, businessId, updated);
    });
  }

  async cancelExpense(
    businessId: string,
    actorUserId: string,
    id: string,
    input: CancelExpenseInput,
  ): Promise<SerializedExpenseDetail> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.expense.findFirst({
        where: { id, businessId },
      });

      if (!existing) {
        throw new NotFoundException('Expense not found');
      }

      if (existing.status === 'CANCELLED') {
        throw new ConflictException('Expense is already cancelled');
      }

      const cancelledAt = new Date();
      const referenceKey = existing.referenceNumber ?? existing.id;

      const updated = await tx.expense.update({
        where: { id: existing.id },
        data: {
          status: 'CANCELLED',
          cancelledAt,
          cancellationReason: input.reason,
        },
        include: {
          branch: { select: BRANCH_SELECT },
        },
      });

      if (this.accountingService) {
        await this.accountingService.reverseExpenseInTx(tx, {
          businessId,
          expenseId: existing.id,
          referenceNumber: existing.referenceNumber ?? undefined,
          actorUserId,
          reason: input.reason,
          reversalDate: cancelledAt,
        });
      }

      const reversalPayment = await tx.paymentTransaction.create({
        data: {
          businessId,
          branchId: existing.branchId,
          partyId: null,
          salesInvoiceId: null,
          purchaseBillId: null,
          referenceNumber: `REV-${referenceKey}`,
          direction: 'IN',
          mode: existing.paymentMode,
          status: 'POSTED',
          amount: existing.amount,
          unallocatedAmount: ZERO,
          paidAt: cancelledAt,
          notes: `Reversal for cancelled expense ${referenceKey}: ${input.reason}`,
          createdByUserId: actorUserId,
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'EXPENSE_CANCELLED',
          entityType: 'Expense',
          entityId: updated.id,
          payload: {
            referenceNumber: updated.referenceNumber,
            reason: input.reason,
            amount: formatMoney(existing.amount),
            paymentMode: existing.paymentMode,
            reversalPaymentTransactionId: reversalPayment.id,
            reversalReferenceNumber: reversalPayment.referenceNumber,
          },
        },
      });

      return this.loadExpenseDetail(tx, businessId, updated);
    });
  }

  async getSummary(
    businessId: string,
    query: ExpenseSummaryQuery,
    now: Date = new Date(),
  ): Promise<ComputedExpenseSummary> {
    if (query.branchId) {
      await this.verifyBranchOwnership(businessId, query.branchId);
    }

    const where: Prisma.ExpenseWhereInput = {
      businessId,
      status: 'POSTED',
    };

    if (query.branchId) {
      where.branchId = query.branchId;
    }

    if (query.category) {
      where.category = { equals: query.category, mode: 'insensitive' };
    }

    if (query.isPettyCash !== undefined) {
      where.isPettyCash = query.isPettyCash === 'true';
    }

    if (query.fromDate || query.toDate) {
      where.incurredAt = {
        ...(query.fromDate ? { gte: new Date(query.fromDate) } : {}),
        ...(query.toDate ? { lte: parseToDateFilter(query.toDate) } : {}),
      };
    }

    const expenses = await this.prisma.expense.findMany({
      where,
      select: {
        amount: true,
        category: true,
        isPettyCash: true,
        incurredAt: true,
      },
    });

    return computeExpenseSummary(expenses, now);
  }
}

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
  InvoiceStatus,
  PartyType,
  PaymentAllocation,
  PaymentTransaction,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AccountingService } from '../accounting-reports/accounting.service';
import { LoyaltyService } from '../pricing-discounts-loyalty/loyalty.service';
import {
  computeDocumentStatusAfterPayment,
  computePaymentAllocationSummary,
  getIndianFiscalYear,
} from './payments.math';
import {
  CancelPaymentInput,
  CreatePayoutInput,
  CreateReceiptInput,
  ListPaymentsQuery,
} from './payments.schemas';

const ZERO = new Prisma.Decimal(0);
const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

type BusinessSummary = {
  id: string;
  name: string;
  legalName: string;
  gstin: string | null;
  stateCode: string | null;
  currency: string;
};

type BranchSummary = {
  id: string;
  code: string;
  name: string;
};

type PartySummary = {
  id: string;
  type: PartyType;
  name: string;
  phone: string | null;
  email?: string | null;
  gstin?: string | null;
  stateCode?: string | null;
  address?: string | null;
  currentBalance?: Prisma.Decimal;
};

type SalesInvoiceSummaryRecord = {
  id: string;
  invoiceNumber: string;
  issuedAt: Date;
  totalAmount: Prisma.Decimal;
  paidAmount: Prisma.Decimal;
  status: InvoiceStatus;
};

type PurchaseBillSummaryRecord = {
  id: string;
  billNumber: string;
  billedAt: Date;
  totalAmount: Prisma.Decimal;
  paidAmount: Prisma.Decimal;
  status: InvoiceStatus;
};

type AllocationRecord = PaymentAllocation & {
  salesInvoice: SalesInvoiceSummaryRecord | null;
  purchaseBill: PurchaseBillSummaryRecord | null;
};

type PaymentListRecord = PaymentTransaction & {
  branch: BranchSummary;
  party: Pick<PartySummary, 'id' | 'type' | 'name' | 'phone'> | null;
  allocations: AllocationRecord[];
};

type PaymentDetailRecord = PaymentTransaction & {
  business: BusinessSummary;
  branch: BranchSummary;
  party: PartySummary | null;
  allocations: AllocationRecord[];
};

export interface SerializedPaymentAllocation {
  id: string;
  paymentId: string;
  salesInvoiceId: string | null;
  purchaseBillId: string | null;
  allocatedAmount: string;
  createdAt: Date;
  salesInvoice: {
    id: string;
    invoiceNumber: string;
    issuedAt: Date;
    totalAmount: string;
    paidAmount: string;
    balanceDue: string;
    status: InvoiceStatus;
  } | null;
  purchaseBill: {
    id: string;
    billNumber: string;
    billedAt: Date;
    totalAmount: string;
    paidAmount: string;
    balanceDue: string;
    status: InvoiceStatus;
  } | null;
}

export interface SerializedPaymentListItem {
  id: string;
  businessId: string;
  branchId: string;
  partyId: string | null;
  salesInvoiceId: string | null;
  purchaseBillId: string | null;
  referenceNumber: string;
  direction: PaymentTransaction['direction'];
  mode: PaymentTransaction['mode'];
  status: PaymentTransaction['status'];
  amount: string;
  allocatedAmount: string;
  unallocatedAmount: string;
  paidAt: Date;
  notes: string | null;
  cancelledAt: Date | null;
  cancellationReason: string | null;
  createdByUserId: string | null;
  createdAt: Date;
  branch: BranchSummary;
  party: Pick<PartySummary, 'id' | 'type' | 'name' | 'phone'> | null;
  allocations: SerializedPaymentAllocation[];
}

export interface SerializedPaymentDetail {
  id: string;
  businessId: string;
  branchId: string;
  partyId: string | null;
  salesInvoiceId: string | null;
  purchaseBillId: string | null;
  referenceNumber: string;
  direction: PaymentTransaction['direction'];
  mode: PaymentTransaction['mode'];
  status: PaymentTransaction['status'];
  amount: string;
  allocatedAmount: string;
  unallocatedAmount: string;
  paidAt: Date;
  notes: string | null;
  cancelledAt: Date | null;
  cancellationReason: string | null;
  createdByUserId: string | null;
  createdAt: Date;
  business: BusinessSummary;
  branch: BranchSummary;
  party: {
    id: string;
    type: PartyType;
    name: string;
    phone: string | null;
    email: string | null;
    gstin: string | null;
    stateCode: string | null;
    address: string | null;
    currentBalance?: string;
  } | null;
  allocations: SerializedPaymentAllocation[];
}

function formatMoney(value: Prisma.Decimal | number | string): string {
  return new Prisma.Decimal(value).toFixed(2);
}

function computeBalanceDue(
  status: InvoiceStatus,
  totalAmount: Prisma.Decimal,
  paidAmount: Prisma.Decimal,
): Prisma.Decimal {
  if (status === 'CANCELLED') {
    return ZERO;
  }
  return Prisma.Decimal.max(
    new Prisma.Decimal(totalAmount).sub(new Prisma.Decimal(paidAmount)),
    ZERO,
  );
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

function computeRequestHash(
  operation: 'RECEIPT' | 'PAYOUT',
  input: CreateReceiptInput | CreatePayoutInput,
): string {
  const { idempotencyKey: _ignored, ...payload } = input;
  const canonical = canonicalizeValue({ operation, ...payload });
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

function serializeAllocation(
  allocation: AllocationRecord,
): SerializedPaymentAllocation {
  return {
    id: allocation.id,
    paymentId: allocation.paymentId,
    salesInvoiceId: allocation.salesInvoiceId,
    purchaseBillId: allocation.purchaseBillId,
    allocatedAmount: formatMoney(allocation.allocatedAmount),
    createdAt: allocation.createdAt,
    salesInvoice: allocation.salesInvoice
      ? {
          id: allocation.salesInvoice.id,
          invoiceNumber: allocation.salesInvoice.invoiceNumber,
          issuedAt: allocation.salesInvoice.issuedAt,
          totalAmount: formatMoney(allocation.salesInvoice.totalAmount),
          paidAmount: formatMoney(allocation.salesInvoice.paidAmount),
          balanceDue: formatMoney(
            computeBalanceDue(
              allocation.salesInvoice.status,
              allocation.salesInvoice.totalAmount,
              allocation.salesInvoice.paidAmount,
            ),
          ),
          status: allocation.salesInvoice.status,
        }
      : null,
    purchaseBill: allocation.purchaseBill
      ? {
          id: allocation.purchaseBill.id,
          billNumber: allocation.purchaseBill.billNumber,
          billedAt: allocation.purchaseBill.billedAt,
          totalAmount: formatMoney(allocation.purchaseBill.totalAmount),
          paidAmount: formatMoney(allocation.purchaseBill.paidAmount),
          balanceDue: formatMoney(
            computeBalanceDue(
              allocation.purchaseBill.status,
              allocation.purchaseBill.totalAmount,
              allocation.purchaseBill.paidAmount,
            ),
          ),
          status: allocation.purchaseBill.status,
        }
      : null,
  };
}

function serializePaymentListItem(
  payment: PaymentListRecord,
): SerializedPaymentListItem {
  const allocatedAmount = Prisma.Decimal.max(
    new Prisma.Decimal(payment.amount).sub(
      new Prisma.Decimal(payment.unallocatedAmount),
    ),
    ZERO,
  );

  return {
    id: payment.id,
    businessId: payment.businessId,
    branchId: payment.branchId,
    partyId: payment.partyId,
    salesInvoiceId: payment.salesInvoiceId,
    purchaseBillId: payment.purchaseBillId,
    referenceNumber: payment.referenceNumber,
    direction: payment.direction,
    mode: payment.mode,
    status: payment.status,
    amount: formatMoney(payment.amount),
    allocatedAmount: formatMoney(allocatedAmount),
    unallocatedAmount: formatMoney(payment.unallocatedAmount),
    paidAt: payment.paidAt,
    notes: payment.notes,
    cancelledAt: payment.cancelledAt,
    cancellationReason: payment.cancellationReason,
    createdByUserId: payment.createdByUserId,
    createdAt: payment.createdAt,
    branch: payment.branch,
    party: payment.party,
    allocations: payment.allocations.map(serializeAllocation),
  };
}

function serializePaymentDetail(
  payment: PaymentDetailRecord,
): SerializedPaymentDetail {
  const allocatedAmount = Prisma.Decimal.max(
    new Prisma.Decimal(payment.amount).sub(
      new Prisma.Decimal(payment.unallocatedAmount),
    ),
    ZERO,
  );

  return {
    id: payment.id,
    businessId: payment.businessId,
    branchId: payment.branchId,
    partyId: payment.partyId,
    salesInvoiceId: payment.salesInvoiceId,
    purchaseBillId: payment.purchaseBillId,
    referenceNumber: payment.referenceNumber,
    direction: payment.direction,
    mode: payment.mode,
    status: payment.status,
    amount: formatMoney(payment.amount),
    allocatedAmount: formatMoney(allocatedAmount),
    unallocatedAmount: formatMoney(payment.unallocatedAmount),
    paidAt: payment.paidAt,
    notes: payment.notes,
    cancelledAt: payment.cancelledAt,
    cancellationReason: payment.cancellationReason,
    createdByUserId: payment.createdByUserId,
    createdAt: payment.createdAt,
    business: payment.business,
    branch: payment.branch,
    party: payment.party
      ? {
          id: payment.party.id,
          type: payment.party.type,
          name: payment.party.name,
          phone: payment.party.phone,
          email: payment.party.email ?? null,
          gstin: payment.party.gstin ?? null,
          stateCode: payment.party.stateCode ?? null,
          address: payment.party.address ?? null,
          ...(payment.party.currentBalance !== undefined
            ? { currentBalance: formatMoney(payment.party.currentBalance) }
            : {}),
        }
      : null,
    allocations: payment.allocations.map(serializeAllocation),
  };
}

const ALLOCATIONS_INCLUDE = {
  include: {
    salesInvoice: {
      select: {
        id: true,
        invoiceNumber: true,
        issuedAt: true,
        totalAmount: true,
        paidAmount: true,
        status: true,
      },
    },
    purchaseBill: {
      select: {
        id: true,
        billNumber: true,
        billedAt: true,
        totalAmount: true,
        paidAmount: true,
        status: true,
      },
    },
  },
  orderBy: { createdAt: 'asc' as const },
} satisfies Prisma.PaymentTransaction$allocationsArgs;

const PAYMENT_DETAIL_INCLUDE = {
  business: {
    select: {
      id: true,
      name: true,
      legalName: true,
      gstin: true,
      stateCode: true,
      currency: true,
    },
  },
  branch: {
    select: {
      id: true,
      code: true,
      name: true,
    },
  },
  party: {
    select: {
      id: true,
      type: true,
      name: true,
      phone: true,
      email: true,
      gstin: true,
      stateCode: true,
      address: true,
      currentBalance: true,
    },
  },
  allocations: ALLOCATIONS_INCLUDE,
} satisfies Prisma.PaymentTransactionInclude;

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly loyaltyService?: LoyaltyService,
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
        select: { id: true, code: true, name: true },
      });
      if (!branch) {
        throw new ForbiddenException('Access denied for target branch');
      }
      return branch;
    }

    const defaultBranch = await tx.branch.findFirst({
      where: { businessId, isActive: true },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      select: { id: true, code: true, name: true },
    });

    if (!defaultBranch) {
      throw new BadRequestException('No active branch found for business');
    }

    return defaultBranch;
  }

  async createReceipt(
    businessId: string,
    actorUserId: string,
    input: CreateReceiptInput,
    headerIdempotencyKey?: string,
  ): Promise<SerializedPaymentDetail> {
    const resolvedIdempotencyKey =
      headerIdempotencyKey?.trim() || input.idempotencyKey?.trim() || undefined;
    const requestHash = computeRequestHash('RECEIPT', input);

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
          return existingKey.responseBody as unknown as SerializedPaymentDetail;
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
            return existingKey.responseBody as unknown as SerializedPaymentDetail;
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

      const party = await tx.party.findFirst({
        where: { id: input.partyId, businessId },
      });
      if (!party) {
        throw new NotFoundException('Customer not found');
      }
      if (party.type !== 'CUSTOMER' && party.type !== 'BOTH') {
        throw new BadRequestException('Selected party is not a customer');
      }

      const allocationsInput = input.allocations ?? [];
      const uniqueInvoiceIds = Array.from(
        new Set(allocationsInput.map((a) => a.salesInvoiceId.trim())),
      );

      const invoices =
        uniqueInvoiceIds.length > 0
          ? await tx.salesInvoice.findMany({
              where: {
                businessId,
                id: { in: uniqueInvoiceIds },
              },
            })
          : [];

      if (invoices.length !== uniqueInvoiceIds.length) {
        throw new NotFoundException(
          'One or more sales invoices were not found',
        );
      }

      const invoiceMap = new Map(invoices.map((inv) => [inv.id, inv]));

      for (const invoice of invoices) {
        if (invoice.customerId !== party.id) {
          throw new BadRequestException(
            `Sales invoice ${invoice.invoiceNumber} does not belong to the selected customer`,
          );
        }
        if (invoice.status === 'CANCELLED') {
          throw new BadRequestException(
            `Cannot allocate receipt to cancelled sales invoice ${invoice.invoiceNumber}`,
          );
        }
      }

      const summary = computePaymentAllocationSummary({
        paymentAmount: input.amount,
        allocations: allocationsInput.map((item) => {
          const inv = invoiceMap.get(item.salesInvoiceId.trim())!;
          const outstanding = Prisma.Decimal.max(
            new Prisma.Decimal(inv.totalAmount).sub(
              new Prisma.Decimal(inv.paidAmount),
            ),
            ZERO,
          );
          return {
            targetId: item.salesInvoiceId.trim(),
            amount: item.amount,
            targetOutstanding: outstanding,
          };
        }),
      });

      const paidAt = input.paidAt ? new Date(input.paidAt) : new Date();
      const fiscalYear = getIndianFiscalYear(paidAt);

      const sequence = await tx.documentSequence.upsert({
        where: {
          businessId_docType_fiscalYear: {
            businessId,
            docType: 'PAYMENT_RECEIPT',
            fiscalYear,
          },
        },
        create: {
          businessId,
          branchId: branch.id,
          docType: 'PAYMENT_RECEIPT',
          prefix: 'RCPT-',
          nextNumber: 2,
          fiscalYear,
        },
        update: {
          nextNumber: { increment: 1 },
        },
      });

      const assignedSeqNumber = sequence.nextNumber - 1;
      const referenceNumber = `${sequence.prefix}${fiscalYear}-${String(assignedSeqNumber).padStart(4, '0')}`;

      const singleInvoiceId =
        summary.normalizedAllocations.length === 1
          ? summary.normalizedAllocations[0].targetId
          : null;

      const createdPayment = await tx.paymentTransaction.create({
        data: {
          businessId,
          branchId: branch.id,
          partyId: party.id,
          salesInvoiceId: singleInvoiceId,
          purchaseBillId: null,
          referenceNumber,
          direction: 'IN',
          mode: input.mode,
          status: 'POSTED',
          amount: summary.paymentAmount,
          unallocatedAmount: summary.unallocatedAmount,
          paidAt,
          notes: input.notes ?? null,
          createdByUserId: actorUserId,
        },
      });

      if (this.accountingService) {
        await this.accountingService.postPaymentInTx(tx, {
          businessId,
          branchId: branch.id,
          paymentId: createdPayment.id,
          referenceNumber,
          direction: 'IN',
          mode: input.mode,
          amount: summary.paymentAmount,
          entryDate: paidAt,
          actorUserId,
          partyName: party.name,
        });
      }

      if (summary.normalizedAllocations.length > 0) {
        await tx.paymentAllocation.createMany({
          data: summary.normalizedAllocations.map((alloc) => ({
            businessId,
            paymentId: createdPayment.id,
            salesInvoiceId: alloc.targetId,
            purchaseBillId: null,
            allocatedAmount: alloc.amount,
          })),
        });

        for (const alloc of summary.normalizedAllocations) {
          const invoice = invoiceMap.get(alloc.targetId)!;
          const newPaidAmount = new Prisma.Decimal(invoice.paidAmount).add(
            alloc.amount,
          );
          const newStatus = computeDocumentStatusAfterPayment(
            invoice.totalAmount,
            newPaidAmount,
          );

          await tx.salesInvoice.update({
            where: { id: invoice.id },
            data: {
              paidAmount: newPaidAmount,
              status: newStatus,
            },
          });

          if (this.loyaltyService) {
            await this.loyaltyService.awardPointsForInvoiceIfEligibleInTx(tx, {
              businessId,
              branchId: branch.id,
              partyId: party.id,
              salesInvoiceId: invoice.id,
              eligibleAmount: invoice.totalAmount,
              invoiceStatus: newStatus,
              actorUserId,
            });
          }
        }
      }

      await tx.party.update({
        where: { id: party.id },
        data: {
          currentBalance: {
            decrement: summary.paymentAmount,
          },
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'PAYMENT_RECEIPT_CREATED',
          entityType: 'PaymentTransaction',
          entityId: createdPayment.id,
          payload: {
            referenceNumber,
            direction: 'IN',
            mode: input.mode,
            partyId: party.id,
            branchId: branch.id,
            amount: formatMoney(summary.paymentAmount),
            totalAllocated: formatMoney(summary.totalAllocated),
            unallocatedAmount: formatMoney(summary.unallocatedAmount),
            allocationCount: summary.normalizedAllocations.length,
          },
        },
      });

      const fullPayment = await tx.paymentTransaction.findUniqueOrThrow({
        where: { id: createdPayment.id },
        include: PAYMENT_DETAIL_INCLUDE,
      });

      const serialized = serializePaymentDetail(fullPayment);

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

  async createPayout(
    businessId: string,
    actorUserId: string,
    input: CreatePayoutInput,
    headerIdempotencyKey?: string,
  ): Promise<SerializedPaymentDetail> {
    const resolvedIdempotencyKey =
      headerIdempotencyKey?.trim() || input.idempotencyKey?.trim() || undefined;
    const requestHash = computeRequestHash('PAYOUT', input);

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
          return existingKey.responseBody as unknown as SerializedPaymentDetail;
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
            return existingKey.responseBody as unknown as SerializedPaymentDetail;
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

      const party = await tx.party.findFirst({
        where: { id: input.partyId, businessId },
      });
      if (!party) {
        throw new NotFoundException('Supplier not found');
      }
      if (party.type !== 'SUPPLIER' && party.type !== 'BOTH') {
        throw new BadRequestException('Selected party is not a supplier');
      }

      const allocationsInput = input.allocations ?? [];
      const uniqueBillIds = Array.from(
        new Set(allocationsInput.map((a) => a.purchaseBillId.trim())),
      );

      const bills =
        uniqueBillIds.length > 0
          ? await tx.purchaseBill.findMany({
              where: {
                businessId,
                id: { in: uniqueBillIds },
              },
            })
          : [];

      if (bills.length !== uniqueBillIds.length) {
        throw new NotFoundException(
          'One or more purchase bills were not found',
        );
      }

      const billMap = new Map(bills.map((bill) => [bill.id, bill]));

      for (const bill of bills) {
        if (bill.supplierId !== party.id) {
          throw new BadRequestException(
            `Purchase bill ${bill.billNumber} does not belong to the selected supplier`,
          );
        }
        if (bill.status === 'CANCELLED') {
          throw new BadRequestException(
            `Cannot allocate payout to cancelled purchase bill ${bill.billNumber}`,
          );
        }
      }

      const summary = computePaymentAllocationSummary({
        paymentAmount: input.amount,
        allocations: allocationsInput.map((item) => {
          const bill = billMap.get(item.purchaseBillId.trim())!;
          const outstanding = Prisma.Decimal.max(
            new Prisma.Decimal(bill.totalAmount).sub(
              new Prisma.Decimal(bill.paidAmount),
            ),
            ZERO,
          );
          return {
            targetId: item.purchaseBillId.trim(),
            amount: item.amount,
            targetOutstanding: outstanding,
          };
        }),
      });

      const paidAt = input.paidAt ? new Date(input.paidAt) : new Date();
      const fiscalYear = getIndianFiscalYear(paidAt);

      const sequence = await tx.documentSequence.upsert({
        where: {
          businessId_docType_fiscalYear: {
            businessId,
            docType: 'PAYMENT_PAYOUT',
            fiscalYear,
          },
        },
        create: {
          businessId,
          branchId: branch.id,
          docType: 'PAYMENT_PAYOUT',
          prefix: 'PYMT-',
          nextNumber: 2,
          fiscalYear,
        },
        update: {
          nextNumber: { increment: 1 },
        },
      });

      const assignedSeqNumber = sequence.nextNumber - 1;
      const referenceNumber = `${sequence.prefix}${fiscalYear}-${String(assignedSeqNumber).padStart(4, '0')}`;

      const singleBillId =
        summary.normalizedAllocations.length === 1
          ? summary.normalizedAllocations[0].targetId
          : null;

      const createdPayment = await tx.paymentTransaction.create({
        data: {
          businessId,
          branchId: branch.id,
          partyId: party.id,
          salesInvoiceId: null,
          purchaseBillId: singleBillId,
          referenceNumber,
          direction: 'OUT',
          mode: input.mode,
          status: 'POSTED',
          amount: summary.paymentAmount,
          unallocatedAmount: summary.unallocatedAmount,
          paidAt,
          notes: input.notes ?? null,
          createdByUserId: actorUserId,
        },
      });

      if (this.accountingService) {
        await this.accountingService.postPaymentInTx(tx, {
          businessId,
          branchId: branch.id,
          paymentId: createdPayment.id,
          referenceNumber,
          direction: 'OUT',
          mode: input.mode,
          amount: summary.paymentAmount,
          entryDate: paidAt,
          actorUserId,
          partyName: party.name,
        });
      }

      if (summary.normalizedAllocations.length > 0) {
        await tx.paymentAllocation.createMany({
          data: summary.normalizedAllocations.map((alloc) => ({
            businessId,
            paymentId: createdPayment.id,
            salesInvoiceId: null,
            purchaseBillId: alloc.targetId,
            allocatedAmount: alloc.amount,
          })),
        });

        for (const alloc of summary.normalizedAllocations) {
          const bill = billMap.get(alloc.targetId)!;
          const newPaidAmount = new Prisma.Decimal(bill.paidAmount).add(
            alloc.amount,
          );
          const newStatus = computeDocumentStatusAfterPayment(
            bill.totalAmount,
            newPaidAmount,
          );

          await tx.purchaseBill.update({
            where: { id: bill.id },
            data: {
              paidAmount: newPaidAmount,
              status: newStatus,
            },
          });
        }
      }

      await tx.party.update({
        where: { id: party.id },
        data: {
          currentBalance: {
            decrement: summary.paymentAmount,
          },
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'PAYMENT_PAYOUT_CREATED',
          entityType: 'PaymentTransaction',
          entityId: createdPayment.id,
          payload: {
            referenceNumber,
            direction: 'OUT',
            mode: input.mode,
            partyId: party.id,
            branchId: branch.id,
            amount: formatMoney(summary.paymentAmount),
            totalAllocated: formatMoney(summary.totalAllocated),
            unallocatedAmount: formatMoney(summary.unallocatedAmount),
            allocationCount: summary.normalizedAllocations.length,
          },
        },
      });

      const fullPayment = await tx.paymentTransaction.findUniqueOrThrow({
        where: { id: createdPayment.id },
        include: PAYMENT_DETAIL_INCLUDE,
      });

      const serialized = serializePaymentDetail(fullPayment);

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

  async listPayments(businessId: string, query: ListPaymentsQuery) {
    if (query.branchId) {
      await this.verifyBranchOwnership(businessId, query.branchId);
    }

    const where: Prisma.PaymentTransactionWhereInput = {
      businessId,
    };

    if (query.direction) {
      where.direction = query.direction;
    }

    if (query.mode) {
      where.mode = query.mode;
    }

    if (query.status) {
      where.status = query.status;
    }

    if (query.partyId) {
      where.partyId = query.partyId;
    }

    if (query.branchId) {
      where.branchId = query.branchId;
    }

    if (query.fromDate || query.toDate) {
      where.paidAt = {
        ...(query.fromDate ? { gte: new Date(query.fromDate) } : {}),
        ...(query.toDate ? { lte: parseToDateFilter(query.toDate) } : {}),
      };
    }

    if (query.search) {
      where.OR = [
        { referenceNumber: { contains: query.search, mode: 'insensitive' } },
        { notes: { contains: query.search, mode: 'insensitive' } },
        {
          party: {
            name: { contains: query.search, mode: 'insensitive' },
          },
        },
        {
          party: {
            phone: { contains: query.search, mode: 'insensitive' },
          },
        },
      ];
    }

    const skip = (query.page - 1) * query.limit;

    const receiptsWhere: Prisma.PaymentTransactionWhereInput = {
      ...where,
      direction: 'IN',
      status: 'POSTED',
    };

    const payoutsWhere: Prisma.PaymentTransactionWhereInput = {
      ...where,
      direction: 'OUT',
      status: 'POSTED',
    };

    const [rows, total, receiptsAgg, payoutsAgg] = await Promise.all([
      this.prisma.paymentTransaction.findMany({
        where,
        skip,
        take: query.limit,
        include: {
          branch: {
            select: {
              id: true,
              code: true,
              name: true,
            },
          },
          party: {
            select: {
              id: true,
              type: true,
              name: true,
              phone: true,
            },
          },
          allocations: ALLOCATIONS_INCLUDE,
        },
        orderBy: [{ paidAt: 'desc' }, { createdAt: 'desc' }],
      }),
      this.prisma.paymentTransaction.count({ where }),
      query.direction === 'OUT' || query.status === 'CANCELLED'
        ? Promise.resolve({ _sum: { amount: ZERO } })
        : this.prisma.paymentTransaction.aggregate({
            where: receiptsWhere,
            _sum: { amount: true },
          }),
      query.direction === 'IN' || query.status === 'CANCELLED'
        ? Promise.resolve({ _sum: { amount: ZERO } })
        : this.prisma.paymentTransaction.aggregate({
            where: payoutsWhere,
            _sum: { amount: true },
          }),
    ]);

    return {
      items: rows.map(serializePaymentListItem),
      total,
      page: query.page,
      limit: query.limit,
      totalPages: Math.ceil(total / query.limit),
      summary: {
        totalReceipts: formatMoney(receiptsAgg._sum.amount ?? ZERO),
        totalPayouts: formatMoney(payoutsAgg._sum.amount ?? ZERO),
      },
    };
  }

  async getPayment(
    businessId: string,
    paymentId: string,
  ): Promise<SerializedPaymentDetail> {
    const payment = await this.prisma.paymentTransaction.findFirst({
      where: { id: paymentId, businessId },
      include: PAYMENT_DETAIL_INCLUDE,
    });

    if (!payment) {
      throw new NotFoundException('Payment transaction not found');
    }

    return serializePaymentDetail(payment);
  }

  async getPartyPayments(
    businessId: string,
    partyId: string,
    query: ListPaymentsQuery,
  ) {
    const party = await this.prisma.party.findFirst({
      where: { id: partyId, businessId },
      select: {
        id: true,
        type: true,
        name: true,
        phone: true,
        email: true,
        gstin: true,
        stateCode: true,
        address: true,
        currentBalance: true,
      },
    });

    if (!party) {
      throw new NotFoundException('Party not found');
    }

    const result = await this.listPayments(businessId, {
      ...query,
      partyId,
    });

    return {
      party: {
        id: party.id,
        type: party.type,
        name: party.name,
        phone: party.phone,
        email: party.email,
        gstin: party.gstin,
        stateCode: party.stateCode,
        address: party.address,
        currentBalance: formatMoney(party.currentBalance),
      },
      ...result,
    };
  }

  async cancelPayment(
    businessId: string,
    actorUserId: string,
    paymentId: string,
    input: CancelPaymentInput,
  ): Promise<SerializedPaymentDetail> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.paymentTransaction.findFirst({
        where: { id: paymentId, businessId },
        include: {
          allocations: true,
        },
      });

      if (!existing) {
        throw new NotFoundException('Payment transaction not found');
      }

      if (existing.status === 'CANCELLED') {
        throw new ConflictException('Payment transaction is already cancelled');
      }

      for (const allocation of existing.allocations) {
        if (allocation.salesInvoiceId) {
          const invoice = await tx.salesInvoice.findFirst({
            where: { id: allocation.salesInvoiceId, businessId },
          });

          if (invoice) {
            const newPaidAmount = Prisma.Decimal.max(
              new Prisma.Decimal(invoice.paidAmount).sub(
                new Prisma.Decimal(allocation.allocatedAmount),
              ),
              ZERO,
            );
            const newStatus =
              invoice.status === 'CANCELLED'
                ? 'CANCELLED'
                : computeDocumentStatusAfterPayment(
                    invoice.totalAmount,
                    newPaidAmount,
                  );

            await tx.salesInvoice.update({
              where: { id: invoice.id },
              data: {
                paidAmount: newPaidAmount,
                status: newStatus,
              },
            });
          }
        }

        if (allocation.purchaseBillId) {
          const bill = await tx.purchaseBill.findFirst({
            where: { id: allocation.purchaseBillId, businessId },
          });

          if (bill) {
            const newPaidAmount = Prisma.Decimal.max(
              new Prisma.Decimal(bill.paidAmount).sub(
                new Prisma.Decimal(allocation.allocatedAmount),
              ),
              ZERO,
            );
            const newStatus =
              bill.status === 'CANCELLED'
                ? 'CANCELLED'
                : computeDocumentStatusAfterPayment(
                    bill.totalAmount,
                    newPaidAmount,
                  );

            await tx.purchaseBill.update({
              where: { id: bill.id },
              data: {
                paidAmount: newPaidAmount,
                status: newStatus,
              },
            });
          }
        }
      }

      if (existing.partyId) {
        await tx.party.update({
          where: { id: existing.partyId },
          data: {
            currentBalance: {
              increment: existing.amount,
            },
          },
        });
      }

      const cancelled = await tx.paymentTransaction.update({
        where: { id: existing.id },
        data: {
          status: 'CANCELLED',
          cancelledAt: new Date(),
          cancellationReason: input.reason,
        },
        include: PAYMENT_DETAIL_INCLUDE,
      });

      if (this.accountingService) {
        await this.accountingService.reversePaymentInTx(tx, {
          businessId,
          paymentId: existing.id,
          direction: existing.direction,
          referenceNumber: existing.referenceNumber,
          actorUserId,
          reason: input.reason,
        });
      }

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId,
          action: 'PAYMENT_CANCELLED',
          entityType: 'PaymentTransaction',
          entityId: existing.id,
          payload: {
            referenceNumber: existing.referenceNumber,
            direction: existing.direction,
            partyId: existing.partyId,
            amount: formatMoney(existing.amount),
            reason: input.reason,
            reversedAllocationCount: existing.allocations.length,
          },
        },
      });

      return serializePaymentDetail(cancelled);
    });
  }
}

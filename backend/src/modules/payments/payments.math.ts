import { BadRequestException } from '@nestjs/common';
import { InvoiceStatus, Prisma } from '@prisma/client';

export type DecimalInput = Prisma.Decimal | string | number;

export interface PaymentAllocationTargetInput {
  targetId: string;
  amount: DecimalInput;
  targetOutstanding: DecimalInput;
}

export interface ComputePaymentAllocationSummaryInput {
  paymentAmount: DecimalInput;
  allocations: PaymentAllocationTargetInput[];
}

export interface NormalizedPaymentAllocation {
  targetId: string;
  amount: Prisma.Decimal;
}

export interface ComputedPaymentAllocationSummary {
  paymentAmount: Prisma.Decimal;
  totalAllocated: Prisma.Decimal;
  unallocatedAmount: Prisma.Decimal;
  normalizedAllocations: NormalizedPaymentAllocation[];
}

const ZERO = new Prisma.Decimal(0);

function toDecimal(value: DecimalInput): Prisma.Decimal {
  return value instanceof Prisma.Decimal ? value : new Prisma.Decimal(value);
}

function roundMoney(value: Prisma.Decimal): Prisma.Decimal {
  return value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

export function getIndianFiscalYear(date: Date = new Date()): string {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth(); // 0 = Jan, 3 = Apr
  const startYear = month >= 3 ? year : year - 1;
  const endYearShort = String((startYear + 1) % 100).padStart(2, '0');
  return `${startYear}-${endYearShort}`;
}

export function computePaymentAllocationSummary(
  input: ComputePaymentAllocationSummaryInput,
): ComputedPaymentAllocationSummary {
  const paymentAmount = roundMoney(toDecimal(input.paymentAmount));

  if (paymentAmount.lte(ZERO)) {
    throw new BadRequestException('Payment amount must be greater than zero');
  }

  const seenTargetIds = new Set<string>();
  const normalizedAllocations: NormalizedPaymentAllocation[] = [];
  let totalAllocated = ZERO;

  for (const allocation of input.allocations) {
    const targetId = allocation.targetId.trim();
    if (!targetId) {
      throw new BadRequestException('Allocation target ID is required');
    }

    if (seenTargetIds.has(targetId)) {
      throw new BadRequestException(
        `Duplicate allocation target ID: ${targetId}`,
      );
    }
    seenTargetIds.add(targetId);

    const amount = roundMoney(toDecimal(allocation.amount));
    if (amount.lte(ZERO)) {
      throw new BadRequestException(
        'Allocation amount must be greater than zero',
      );
    }

    const targetOutstanding = roundMoney(
      toDecimal(allocation.targetOutstanding),
    );
    if (amount.gt(targetOutstanding)) {
      throw new BadRequestException(
        `Allocation amount (${amount.toFixed(2)}) exceeds document outstanding balance (${targetOutstanding.toFixed(2)})`,
      );
    }

    totalAllocated = roundMoney(totalAllocated.add(amount));
    normalizedAllocations.push({ targetId, amount });
  }

  if (totalAllocated.gt(paymentAmount)) {
    throw new BadRequestException(
      `Total allocated amount (${totalAllocated.toFixed(2)}) exceeds payment amount (${paymentAmount.toFixed(2)})`,
    );
  }

  const unallocatedAmount = roundMoney(paymentAmount.sub(totalAllocated));

  return {
    paymentAmount,
    totalAllocated,
    unallocatedAmount,
    normalizedAllocations,
  };
}

export function computeDocumentStatusAfterPayment(
  totalAmount: DecimalInput,
  newPaidAmount: DecimalInput,
): InvoiceStatus {
  const total = roundMoney(toDecimal(totalAmount));
  const paid = roundMoney(toDecimal(newPaidAmount));

  if (paid.gte(total)) {
    return 'PAID';
  }
  if (paid.lte(ZERO)) {
    return 'UNPAID';
  }
  return 'PARTIAL';
}

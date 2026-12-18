import { BadRequestException } from '@nestjs/common';
import {
  Prisma,
  RefundSettlementType,
  ReturnItemCondition,
  SalesReturnStatus,
} from '@prisma/client';
import { GstSplit, GstType, splitGstAmount } from '../sales-invoicing/sales.math';

export type DecimalInput = Prisma.Decimal | string | number;

export interface OriginalInvoiceItemSnapshot {
  id: string;
  productId: string;
  quantity: DecimalInput;
  unitPrice: DecimalInput;
  discountAmount: DecimalInput;
  taxRate: DecimalInput;
  taxAmount: DecimalInput;
  lineTotal: DecimalInput;
  costPriceSnapshot: DecimalInput;
}

export interface OriginalInvoiceTotalsSnapshot {
  subtotal: DecimalInput;
  discountAmount: DecimalInput;
  taxAmount: DecimalInput;
  totalAmount: DecimalInput;
  items?: Array<{
    discountAmount: DecimalInput;
  }>;
}

export interface SalesReturnLineInput {
  originalItem: OriginalInvoiceItemSnapshot;
  quantity: DecimalInput;
  condition: ReturnItemCondition;
  reason?: string | null;
}

export interface ComputeSalesReturnTotalsInput {
  originalInvoice: OriginalInvoiceTotalsSnapshot;
  items: SalesReturnLineInput[];
  gstType: GstType;
  settlementType: RefundSettlementType;
}

export interface ComputedSalesReturnLine {
  originalInvoiceItemId: string;
  productId: string;
  quantity: Prisma.Decimal;
  unitPrice: Prisma.Decimal;
  costPriceSnapshot: Prisma.Decimal;
  lineSubtotal: Prisma.Decimal;
  discountAmount: Prisma.Decimal;
  taxableAmount: Prisma.Decimal;
  taxRate: Prisma.Decimal;
  taxAmount: Prisma.Decimal;
  lineTotal: Prisma.Decimal;
  condition: ReturnItemCondition;
  reason: string | null;
}

export interface ComputedSalesReturnTotals extends GstSplit {
  items: ComputedSalesReturnLine[];
  subtotal: Prisma.Decimal;
  discountAmount: Prisma.Decimal;
  taxableAmount: Prisma.Decimal;
  taxAmount: Prisma.Decimal;
  totalAmount: Prisma.Decimal;
  refundAmount: Prisma.Decimal;
  creditAmount: Prisma.Decimal;
  gstType: GstType;
  settlementType: RefundSettlementType;
}

export interface SalesReturnSummaryItemInput {
  quantity: DecimalInput;
  condition: ReturnItemCondition;
}

export interface SalesReturnSummaryRecordInput {
  status: SalesReturnStatus;
  reason: string;
  totalAmount: DecimalInput;
  refundAmount: DecimalInput;
  creditAmount: DecimalInput;
  taxAmount: DecimalInput;
  returnedAt: Date | string;
  items: SalesReturnSummaryItemInput[];
}

export interface SalesReturnReasonBreakdownItem {
  reason: string;
  count: number;
  amount: string;
  percentage: number;
}

export interface ComputedSalesReturnsSummary {
  totalReturns: number;
  approvedReturnsCount: number;
  pendingReturnsCount: number;
  cancelledReturnsCount: number;
  totalReturnValue: string;
  totalRefundAmount: string;
  totalCreditAmount: string;
  totalTaxReversed: string;
  saleableRestockedQty: string;
  damagedQty: string;
  currentMonthReturnValue: string;
  reasonBreakdown: SalesReturnReasonBreakdownItem[];
}

const ZERO = new Prisma.Decimal(0);
const HUNDRED = new Prisma.Decimal(100);

function toDecimal(value: DecimalInput | null | undefined): Prisma.Decimal {
  if (value === null || value === undefined) {
    return ZERO;
  }
  return value instanceof Prisma.Decimal ? value : new Prisma.Decimal(value);
}

function roundMoney(value: Prisma.Decimal): Prisma.Decimal {
  return value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

function roundQuantity(value: Prisma.Decimal): Prisma.Decimal {
  return value.toDecimalPlaces(3, Prisma.Decimal.ROUND_HALF_UP);
}

function formatMoney(value: Prisma.Decimal): string {
  return roundMoney(value).toFixed(2);
}

function formatQuantity(value: Prisma.Decimal): string {
  return roundQuantity(value).toFixed(3);
}

export function computeSalesReturnTotals(
  input: ComputeSalesReturnTotalsInput,
): ComputedSalesReturnTotals {
  if (!input.items.length) {
    throw new BadRequestException('At least one return item is required');
  }

  const originalInvoiceSubtotal = roundMoney(
    toDecimal(input.originalInvoice.subtotal),
  );
  const originalInvoiceDiscount = roundMoney(
    Prisma.Decimal.max(toDecimal(input.originalInvoice.discountAmount), ZERO),
  );
  const originalInvoiceTotal = roundMoney(
    toDecimal(input.originalInvoice.totalAmount),
  );

  // Determine whether the original invoice has an unallocated invoice-level
  // discount beyond the sum of item-level discounts. (SalesService already
  // allocates invoice-level discounts into SalesInvoiceItem.discountAmount,
  // but invoices created with unallocated invoice discounts are also handled.)
  let unallocatedInvoiceDiscount = ZERO;
  let originalNetBase = originalInvoiceSubtotal;

  if (input.originalInvoice.items && input.originalInvoice.items.length > 0) {
    const sumAllItemDiscounts = roundMoney(
      input.originalInvoice.items.reduce(
        (sum, item) =>
          sum.add(Prisma.Decimal.max(toDecimal(item.discountAmount), ZERO)),
        ZERO,
      ),
    );
    unallocatedInvoiceDiscount = roundMoney(
      Prisma.Decimal.max(
        originalInvoiceDiscount.sub(sumAllItemDiscounts),
        ZERO,
      ),
    );
    originalNetBase = roundMoney(
      Prisma.Decimal.max(
        originalInvoiceSubtotal.sub(sumAllItemDiscounts),
        ZERO,
      ),
    );
  } else if (originalInvoiceDiscount.gt(ZERO)) {
    const anyPassedItemHasDiscount = input.items.some((line) =>
      toDecimal(line.originalItem.discountAmount).gt(ZERO),
    );
    if (!anyPassedItemHasDiscount) {
      unallocatedInvoiceDiscount = originalInvoiceDiscount;
      originalNetBase = originalInvoiceSubtotal;
    }
  }

  const computedItems: ComputedSalesReturnLine[] = input.items.map((line) => {
    const origQty = roundQuantity(toDecimal(line.originalItem.quantity));
    const returnQty = roundQuantity(toDecimal(line.quantity));

    if (origQty.lte(ZERO)) {
      throw new BadRequestException(
        'Original invoice item quantity must be greater than zero',
      );
    }
    if (returnQty.lte(ZERO)) {
      throw new BadRequestException('Return quantity must be greater than zero');
    }
    if (returnQty.gt(origQty)) {
      throw new BadRequestException(
        'Return quantity cannot exceed original invoice item quantity',
      );
    }

    const unitPrice = roundMoney(toDecimal(line.originalItem.unitPrice));
    const costPriceSnapshot = roundMoney(
      toDecimal(line.originalItem.costPriceSnapshot),
    );
    const origItemDiscount = roundMoney(
      Prisma.Decimal.max(toDecimal(line.originalItem.discountAmount), ZERO),
    );
    const origTaxRate = roundMoney(
      Prisma.Decimal.max(toDecimal(line.originalItem.taxRate), ZERO),
    );
    const origTaxAmount = roundMoney(
      Prisma.Decimal.max(toDecimal(line.originalItem.taxAmount), ZERO),
    );

    const isFullLineReturn = returnQty.eq(origQty);
    const lineSubtotal = roundMoney(returnQty.mul(unitPrice));

    const proRataItemDiscount = isFullLineReturn
      ? Prisma.Decimal.min(origItemDiscount, lineSubtotal)
      : roundMoney(
          Prisma.Decimal.min(
            origItemDiscount.mul(returnQty).div(origQty),
            lineSubtotal,
          ),
        );

    const netAfterItemDiscount = roundMoney(
      Prisma.Decimal.max(lineSubtotal.sub(proRataItemDiscount), ZERO),
    );

    let extraInvoiceDiscount = ZERO;
    if (
      unallocatedInvoiceDiscount.gt(ZERO) &&
      originalNetBase.gt(ZERO) &&
      netAfterItemDiscount.gt(ZERO)
    ) {
      extraInvoiceDiscount = roundMoney(
        Prisma.Decimal.min(
          unallocatedInvoiceDiscount
            .mul(netAfterItemDiscount)
            .div(originalNetBase),
          netAfterItemDiscount,
        ),
      );
    }

    const discountAmount = roundMoney(
      Prisma.Decimal.min(
        proRataItemDiscount.add(extraInvoiceDiscount),
        lineSubtotal,
      ),
    );
    const taxableAmount = roundMoney(
      Prisma.Decimal.max(lineSubtotal.sub(discountAmount), ZERO),
    );

    let taxAmount: Prisma.Decimal;
    if (isFullLineReturn && extraInvoiceDiscount.eq(ZERO)) {
      taxAmount = origTaxAmount;
    } else if (origTaxRate.gt(ZERO)) {
      taxAmount = roundMoney(taxableAmount.mul(origTaxRate).div(HUNDRED));
    } else if (origTaxAmount.gt(ZERO)) {
      taxAmount = roundMoney(origTaxAmount.mul(returnQty).div(origQty));
    } else {
      taxAmount = ZERO;
    }

    const lineTotal = roundMoney(taxableAmount.add(taxAmount));

    return {
      originalInvoiceItemId: line.originalItem.id,
      productId: line.originalItem.productId,
      quantity: returnQty,
      unitPrice,
      costPriceSnapshot,
      lineSubtotal,
      discountAmount,
      taxableAmount,
      taxRate: origTaxRate,
      taxAmount,
      lineTotal,
      condition: line.condition,
      reason: line.reason ?? null,
    };
  });

  const subtotal = roundMoney(
    computedItems.reduce((sum, item) => sum.add(item.lineSubtotal), ZERO),
  );
  const discountAmount = roundMoney(
    computedItems.reduce((sum, item) => sum.add(item.discountAmount), ZERO),
  );
  const taxableAmount = roundMoney(
    computedItems.reduce((sum, item) => sum.add(item.taxableAmount), ZERO),
  );
  const taxAmount = roundMoney(
    computedItems.reduce((sum, item) => sum.add(item.taxAmount), ZERO),
  );
  const totalAmount = roundMoney(
    computedItems.reduce((sum, item) => sum.add(item.lineTotal), ZERO),
  );

  if (totalAmount.lte(ZERO)) {
    throw new BadRequestException(
      'Sales return total amount must be greater than zero',
    );
  }

  if (originalInvoiceTotal.gt(ZERO) && totalAmount.gt(originalInvoiceTotal)) {
    throw new BadRequestException(
      'Sales return total amount cannot exceed original invoice total amount',
    );
  }

  const gstSplit = splitGstAmount(taxAmount, input.gstType);

  const refundAmount =
    input.settlementType === 'REFUND' ? totalAmount : ZERO;
  const creditAmount =
    input.settlementType === 'CUSTOMER_CREDIT' ? totalAmount : ZERO;

  if (refundAmount.add(creditAmount).gt(totalAmount)) {
    throw new BadRequestException(
      'Refund and credit settlement cannot exceed eligible return value',
    );
  }

  return {
    items: computedItems,
    subtotal,
    discountAmount,
    taxableAmount,
    taxAmount,
    cgstAmount: gstSplit.cgstAmount,
    sgstAmount: gstSplit.sgstAmount,
    igstAmount: gstSplit.igstAmount,
    totalAmount,
    refundAmount,
    creditAmount,
    gstType: input.gstType,
    settlementType: input.settlementType,
  };
}

export function computeSalesReturnsSummary(
  returns: SalesReturnSummaryRecordInput[],
  now: Date = new Date(),
): ComputedSalesReturnsSummary {
  const currentYear = now.getUTCFullYear();
  const currentMonth = now.getUTCMonth();

  let approvedReturnsCount = 0;
  let pendingReturnsCount = 0;
  let cancelledReturnsCount = 0;

  let totalReturnValue = ZERO;
  let totalRefundAmount = ZERO;
  let totalCreditAmount = ZERO;
  let totalTaxReversed = ZERO;
  let saleableRestockedQty = ZERO;
  let damagedQty = ZERO;
  let currentMonthReturnValue = ZERO;

  const reasonMap = new Map<string, { count: number; amount: Prisma.Decimal }>();

  for (const ret of returns) {
    if (ret.status === 'APPROVED') {
      approvedReturnsCount += 1;
    } else if (ret.status === 'PENDING') {
      pendingReturnsCount += 1;
    } else if (ret.status === 'CANCELLED') {
      cancelledReturnsCount += 1;
    }

    if (ret.status !== 'APPROVED') {
      continue;
    }

    const retTotal = roundMoney(toDecimal(ret.totalAmount));
    const retRefund = roundMoney(toDecimal(ret.refundAmount));
    const retCredit = roundMoney(toDecimal(ret.creditAmount));
    const retTax = roundMoney(toDecimal(ret.taxAmount));

    totalReturnValue = roundMoney(totalReturnValue.add(retTotal));
    totalRefundAmount = roundMoney(totalRefundAmount.add(retRefund));
    totalCreditAmount = roundMoney(totalCreditAmount.add(retCredit));
    totalTaxReversed = roundMoney(totalTaxReversed.add(retTax));

    const returnedAt =
      ret.returnedAt instanceof Date ? ret.returnedAt : new Date(ret.returnedAt);
    if (
      returnedAt.getUTCFullYear() === currentYear &&
      returnedAt.getUTCMonth() === currentMonth
    ) {
      currentMonthReturnValue = roundMoney(
        currentMonthReturnValue.add(retTotal),
      );
    }

    for (const item of ret.items) {
      const qty = roundQuantity(toDecimal(item.quantity));
      if (item.condition === 'SALEABLE') {
        saleableRestockedQty = roundQuantity(saleableRestockedQty.add(qty));
      } else {
        damagedQty = roundQuantity(damagedQty.add(qty));
      }
    }

    const reasonKey = ret.reason || 'OTHER';
    const existingReason = reasonMap.get(reasonKey) ?? {
      count: 0,
      amount: ZERO,
    };
    existingReason.count += 1;
    existingReason.amount = roundMoney(existingReason.amount.add(retTotal));
    reasonMap.set(reasonKey, existingReason);
  }

  const reasonBreakdown: SalesReturnReasonBreakdownItem[] = Array.from(
    reasonMap.entries(),
  )
    .sort((a, b) => {
      const cmp = b[1].amount.comparedTo(a[1].amount);
      return cmp !== 0 ? cmp : a[0].localeCompare(b[0]);
    })
    .map(([reason, stats]) => ({
      reason,
      count: stats.count,
      amount: formatMoney(stats.amount),
      percentage: totalReturnValue.gt(ZERO)
        ? stats.amount
            .div(totalReturnValue)
            .mul(HUNDRED)
            .toDecimalPlaces(1, Prisma.Decimal.ROUND_HALF_UP)
            .toNumber()
        : 0,
    }));

  return {
    totalReturns: returns.length,
    approvedReturnsCount,
    pendingReturnsCount,
    cancelledReturnsCount,
    totalReturnValue: formatMoney(totalReturnValue),
    totalRefundAmount: formatMoney(totalRefundAmount),
    totalCreditAmount: formatMoney(totalCreditAmount),
    totalTaxReversed: formatMoney(totalTaxReversed),
    saleableRestockedQty: formatQuantity(saleableRestockedQty),
    damagedQty: formatQuantity(damagedQty),
    currentMonthReturnValue: formatMoney(currentMonthReturnValue),
    reasonBreakdown,
  };
}

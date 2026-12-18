import { BadRequestException } from '@nestjs/common';
import {
  Prisma,
  PurchaseReturnSettlementType,
  PurchaseReturnStatus,
  ReturnItemCondition,
} from '@prisma/client';
import { GstSplit, GstType, splitGstAmount } from '../sales-invoicing/sales.math';

export type DecimalInput = Prisma.Decimal | string | number;

export interface OriginalPurchaseBillItemSnapshot {
  id: string;
  productId: string;
  quantity: DecimalInput;
  unitCost: DecimalInput;
  discountAmount: DecimalInput;
  taxRate: DecimalInput;
  taxAmount: DecimalInput;
  lineTotal: DecimalInput;
  batchNumber?: string | null;
}

export interface OriginalPurchaseBillTotalsSnapshot {
  subtotal: DecimalInput;
  discountAmount: DecimalInput;
  taxAmount: DecimalInput;
  totalAmount: DecimalInput;
  items?: Array<{
    discountAmount: DecimalInput;
  }>;
}

export interface PurchaseReturnLineInput {
  originalItem: OriginalPurchaseBillItemSnapshot;
  quantity: DecimalInput;
  condition: ReturnItemCondition;
  reason?: string | null;
  batchNumber?: string | null;
}

export interface ComputePurchaseReturnTotalsInput {
  originalBill: OriginalPurchaseBillTotalsSnapshot;
  items: PurchaseReturnLineInput[];
  gstType: GstType;
  settlementType: PurchaseReturnSettlementType;
}

export interface ComputedPurchaseReturnLine {
  originalBillItemId: string;
  productId: string;
  quantity: Prisma.Decimal;
  unitCost: Prisma.Decimal;
  costPriceSnapshot: Prisma.Decimal;
  lineSubtotal: Prisma.Decimal;
  discountAmount: Prisma.Decimal;
  taxableAmount: Prisma.Decimal;
  taxRate: Prisma.Decimal;
  taxAmount: Prisma.Decimal;
  lineTotal: Prisma.Decimal;
  batchNumber: string | null;
  condition: ReturnItemCondition;
  reason: string | null;
}

export interface ComputedPurchaseReturnTotals extends GstSplit {
  items: ComputedPurchaseReturnLine[];
  subtotal: Prisma.Decimal;
  discountAmount: Prisma.Decimal;
  taxableAmount: Prisma.Decimal;
  taxAmount: Prisma.Decimal;
  totalAmount: Prisma.Decimal;
  refundAmount: Prisma.Decimal;
  creditAmount: Prisma.Decimal;
  remainingCreditAmount: Prisma.Decimal;
  gstType: GstType;
  settlementType: PurchaseReturnSettlementType;
}

export interface PurchaseReturnSummaryItemInput {
  quantity: DecimalInput;
  condition: ReturnItemCondition;
}

export interface PurchaseReturnSummaryRecordInput {
  status: PurchaseReturnStatus;
  reason: string;
  totalAmount: DecimalInput;
  refundAmount: DecimalInput;
  creditAmount: DecimalInput;
  remainingCreditAmount: DecimalInput;
  taxAmount: DecimalInput;
  returnedAt: Date | string;
  items: PurchaseReturnSummaryItemInput[];
}

export interface PurchaseReturnReasonBreakdownItem {
  reason: string;
  count: number;
  amount: string;
  percentage: number;
}

export interface ComputedPurchaseReturnsSummary {
  totalReturns: number;
  approvedReturnsCount: number;
  pendingReturnsCount: number;
  cancelledReturnsCount: number;
  totalReturnValue: string;
  totalRefundAmount: string;
  totalCreditAmount: string;
  remainingCreditTotal: string;
  totalTaxReversed: string;
  saleableDeductedQty: string;
  damagedQty: string;
  currentMonthReturnValue: string;
  reasonBreakdown: PurchaseReturnReasonBreakdownItem[];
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

export function computePurchaseReturnTotals(
  input: ComputePurchaseReturnTotalsInput,
): ComputedPurchaseReturnTotals {
  if (!input.items.length) {
    throw new BadRequestException('At least one return item is required');
  }

  const originalBillSubtotal = roundMoney(
    toDecimal(input.originalBill.subtotal),
  );
  const originalBillDiscount = roundMoney(
    Prisma.Decimal.max(toDecimal(input.originalBill.discountAmount), ZERO),
  );
  const originalBillTotal = roundMoney(
    toDecimal(input.originalBill.totalAmount),
  );

  let unallocatedBillDiscount = ZERO;
  let originalNetBase = originalBillSubtotal;

  if (input.originalBill.items && input.originalBill.items.length > 0) {
    const sumAllItemDiscounts = roundMoney(
      input.originalBill.items.reduce(
        (sum, item) =>
          sum.add(Prisma.Decimal.max(toDecimal(item.discountAmount), ZERO)),
        ZERO,
      ),
    );
    unallocatedBillDiscount = roundMoney(
      Prisma.Decimal.max(
        originalBillDiscount.sub(sumAllItemDiscounts),
        ZERO,
      ),
    );
    originalNetBase = roundMoney(
      Prisma.Decimal.max(
        originalBillSubtotal.sub(sumAllItemDiscounts),
        ZERO,
      ),
    );
  } else if (originalBillDiscount.gt(ZERO)) {
    const anyPassedItemHasDiscount = input.items.some((line) =>
      toDecimal(line.originalItem.discountAmount).gt(ZERO),
    );
    if (!anyPassedItemHasDiscount) {
      unallocatedBillDiscount = originalBillDiscount;
      originalNetBase = originalBillSubtotal;
    }
  }

  const computedItems: ComputedPurchaseReturnLine[] = input.items.map((line) => {
    const origQty = roundQuantity(toDecimal(line.originalItem.quantity));
    const returnQty = roundQuantity(toDecimal(line.quantity));

    if (origQty.lte(ZERO)) {
      throw new BadRequestException(
        'Original purchase bill item quantity must be greater than zero',
      );
    }
    if (returnQty.lte(ZERO)) {
      throw new BadRequestException('Return quantity must be greater than zero');
    }
    if (returnQty.gt(origQty)) {
      throw new BadRequestException(
        'Return quantity cannot exceed original purchase bill item quantity',
      );
    }

    const unitCost = roundMoney(toDecimal(line.originalItem.unitCost));
    const costPriceSnapshot = unitCost;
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
    const lineSubtotal = roundMoney(returnQty.mul(unitCost));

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

    let extraBillDiscount = ZERO;
    if (
      unallocatedBillDiscount.gt(ZERO) &&
      originalNetBase.gt(ZERO) &&
      netAfterItemDiscount.gt(ZERO)
    ) {
      extraBillDiscount = roundMoney(
        Prisma.Decimal.min(
          unallocatedBillDiscount
            .mul(netAfterItemDiscount)
            .div(originalNetBase),
          netAfterItemDiscount,
        ),
      );
    }

    const discountAmount = roundMoney(
      Prisma.Decimal.min(
        proRataItemDiscount.add(extraBillDiscount),
        lineSubtotal,
      ),
    );
    const taxableAmount = roundMoney(
      Prisma.Decimal.max(lineSubtotal.sub(discountAmount), ZERO),
    );

    let taxAmount: Prisma.Decimal;
    if (isFullLineReturn && extraBillDiscount.eq(ZERO)) {
      taxAmount = origTaxAmount;
    } else if (origTaxRate.gt(ZERO)) {
      taxAmount = roundMoney(taxableAmount.mul(origTaxRate).div(HUNDRED));
    } else if (origTaxAmount.gt(ZERO)) {
      taxAmount = roundMoney(origTaxAmount.mul(returnQty).div(origQty));
    } else {
      taxAmount = ZERO;
    }

    const lineTotal = roundMoney(taxableAmount.add(taxAmount));

    const resolvedBatch =
      line.batchNumber?.trim() ||
      line.originalItem.batchNumber?.trim() ||
      null;

    return {
      originalBillItemId: line.originalItem.id,
      productId: line.originalItem.productId,
      quantity: returnQty,
      unitCost,
      costPriceSnapshot,
      lineSubtotal,
      discountAmount,
      taxableAmount,
      taxRate: origTaxRate,
      taxAmount,
      lineTotal,
      batchNumber: resolvedBatch,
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
      'Purchase return total amount must be greater than zero',
    );
  }

  if (originalBillTotal.gt(ZERO) && totalAmount.gt(originalBillTotal)) {
    throw new BadRequestException(
      'Purchase return total amount cannot exceed original purchase bill total amount',
    );
  }

  const gstSplit = splitGstAmount(taxAmount, input.gstType);

  const refundAmount =
    input.settlementType === 'SUPPLIER_REFUND' ? totalAmount : ZERO;
  const creditAmount =
    input.settlementType === 'SUPPLIER_CREDIT' ? totalAmount : ZERO;
  const remainingCreditAmount = creditAmount;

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
    remainingCreditAmount,
    gstType: input.gstType,
    settlementType: input.settlementType,
  };
}

export function computePurchaseReturnsSummary(
  returns: PurchaseReturnSummaryRecordInput[],
  now: Date = new Date(),
): ComputedPurchaseReturnsSummary {
  const currentYear = now.getUTCFullYear();
  const currentMonth = now.getUTCMonth();

  let approvedReturnsCount = 0;
  let pendingReturnsCount = 0;
  let cancelledReturnsCount = 0;

  let totalReturnValue = ZERO;
  let totalRefundAmount = ZERO;
  let totalCreditAmount = ZERO;
  let remainingCreditTotal = ZERO;
  let totalTaxReversed = ZERO;
  let saleableDeductedQty = ZERO;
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
    const retRemainingCredit = roundMoney(toDecimal(ret.remainingCreditAmount));
    const retTax = roundMoney(toDecimal(ret.taxAmount));

    totalReturnValue = roundMoney(totalReturnValue.add(retTotal));
    totalRefundAmount = roundMoney(totalRefundAmount.add(retRefund));
    totalCreditAmount = roundMoney(totalCreditAmount.add(retCredit));
    remainingCreditTotal = roundMoney(
      remainingCreditTotal.add(retRemainingCredit),
    );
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
        saleableDeductedQty = roundQuantity(saleableDeductedQty.add(qty));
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

  const reasonBreakdown: PurchaseReturnReasonBreakdownItem[] = Array.from(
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
    remainingCreditTotal: formatMoney(remainingCreditTotal),
    totalTaxReversed: formatMoney(totalTaxReversed),
    saleableDeductedQty: formatQuantity(saleableDeductedQty),
    damagedQty: formatQuantity(damagedQty),
    currentMonthReturnValue: formatMoney(currentMonthReturnValue),
    reasonBreakdown,
  };
}

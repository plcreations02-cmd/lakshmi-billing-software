import { InvoiceStatus, PaymentMode, Prisma } from '@prisma/client';

export type GstType = 'INTRA_STATE' | 'INTER_STATE';

export type DecimalInput = Prisma.Decimal | string | number;

export interface PurchaseBillLineInput {
  quantity: DecimalInput;
  unitCost: DecimalInput;
  discountAmount?: DecimalInput | null;
  taxRate?: DecimalInput | null;
}

export interface ComputePurchaseBillTotalsInput {
  items: PurchaseBillLineInput[];
  billDiscount?: DecimalInput | null;
  taxType: GstType;
  paymentMode: PaymentMode;
  paidAmount?: DecimalInput | null;
}

export interface ComputedPurchaseBillLine {
  quantity: Prisma.Decimal;
  unitCost: Prisma.Decimal;
  lineSubtotal: Prisma.Decimal;
  lineDiscount: Prisma.Decimal;
  allocatedBillDiscount: Prisma.Decimal;
  totalLineDiscount: Prisma.Decimal;
  taxableAmount: Prisma.Decimal;
  taxRate: Prisma.Decimal;
  taxAmount: Prisma.Decimal;
  lineTotal: Prisma.Decimal;
}

export interface GstSplit {
  cgstAmount: Prisma.Decimal;
  sgstAmount: Prisma.Decimal;
  igstAmount: Prisma.Decimal;
}

export interface ComputedPurchaseBillTotals extends GstSplit {
  items: ComputedPurchaseBillLine[];
  subtotal: Prisma.Decimal;
  itemDiscountTotal: Prisma.Decimal;
  billDiscount: Prisma.Decimal;
  discountAmount: Prisma.Decimal;
  taxableAmount: Prisma.Decimal;
  taxAmount: Prisma.Decimal;
  grandTotal: Prisma.Decimal;
  effectivePaid: Prisma.Decimal;
  balanceDue: Prisma.Decimal;
  status: InvoiceStatus;
  taxType: GstType;
}

const ZERO = new Prisma.Decimal(0);
const HUNDRED = new Prisma.Decimal(100);
const TWO = new Prisma.Decimal(2);

function toDecimal(value: DecimalInput | null | undefined): Prisma.Decimal {
  if (value === null || value === undefined) {
    return ZERO;
  }
  return value instanceof Prisma.Decimal ? value : new Prisma.Decimal(value);
}

function roundMoney(value: Prisma.Decimal): Prisma.Decimal {
  return value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

export function splitGstAmount(
  taxAmount: DecimalInput,
  taxType: GstType,
): GstSplit {
  const totalTax = roundMoney(toDecimal(taxAmount));

  if (taxType === 'INTER_STATE') {
    return {
      cgstAmount: ZERO,
      sgstAmount: ZERO,
      igstAmount: totalTax,
    };
  }

  const cgstAmount = roundMoney(totalTax.div(TWO));
  const sgstAmount = roundMoney(totalTax.sub(cgstAmount));

  return {
    cgstAmount,
    sgstAmount,
    igstAmount: ZERO,
  };
}

export function determineGstType(
  businessStateCode?: string | null,
  supplierStateCode?: string | null,
  explicitGstType?: GstType | null,
): GstType {
  if (explicitGstType) {
    return explicitGstType;
  }

  const normalizedBusiness = businessStateCode?.trim().toUpperCase();
  const normalizedSupplier = supplierStateCode?.trim().toUpperCase();

  if (
    normalizedBusiness &&
    normalizedSupplier &&
    normalizedBusiness !== normalizedSupplier
  ) {
    return 'INTER_STATE';
  }

  return 'INTRA_STATE';
}

export function getIndianFiscalYear(date: Date = new Date()): string {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth(); // 0 = Jan, 3 = Apr
  const startYear = month >= 3 ? year : year - 1;
  const endYearShort = String((startYear + 1) % 100).padStart(2, '0');
  return `${startYear}-${endYearShort}`;
}

export function computePurchaseBillTotals(
  input: ComputePurchaseBillTotalsInput,
): ComputedPurchaseBillTotals {
  const preliminary = input.items.map((item) => {
    const quantity = toDecimal(item.quantity).toDecimalPlaces(
      3,
      Prisma.Decimal.ROUND_HALF_UP,
    );
    const unitCost = roundMoney(toDecimal(item.unitCost));
    const taxRate = roundMoney(toDecimal(item.taxRate));
    const rawItemDiscount = Prisma.Decimal.max(
      toDecimal(item.discountAmount),
      ZERO,
    );

    const lineSubtotal = roundMoney(quantity.mul(unitCost));
    const lineDiscount = roundMoney(
      Prisma.Decimal.min(rawItemDiscount, lineSubtotal),
    );
    const netBeforeBillDiscount = lineSubtotal.sub(lineDiscount);

    return {
      quantity,
      unitCost,
      taxRate,
      lineSubtotal,
      lineDiscount,
      netBeforeBillDiscount,
    };
  });

  const totalNetBeforeBillDiscount = preliminary.reduce(
    (sum, line) => sum.add(line.netBeforeBillDiscount),
    ZERO,
  );

  const rawBillDiscount = Prisma.Decimal.max(
    toDecimal(input.billDiscount),
    ZERO,
  );
  const cappedBillDiscount = roundMoney(
    Prisma.Decimal.min(rawBillDiscount, totalNetBeforeBillDiscount),
  );

  let lastPositiveNetIndex = -1;
  for (let i = preliminary.length - 1; i >= 0; i -= 1) {
    if (preliminary[i].netBeforeBillDiscount.gt(ZERO)) {
      lastPositiveNetIndex = i;
      break;
    }
  }

  let allocatedSoFar = ZERO;
  const computedItems: ComputedPurchaseBillLine[] = preliminary.map(
    (line, index) => {
      let allocatedBillDiscount = ZERO;

      if (
        cappedBillDiscount.gt(ZERO) &&
        totalNetBeforeBillDiscount.gt(ZERO) &&
        line.netBeforeBillDiscount.gt(ZERO)
      ) {
        if (index === lastPositiveNetIndex) {
          allocatedBillDiscount = roundMoney(
            Prisma.Decimal.min(
              Prisma.Decimal.max(cappedBillDiscount.sub(allocatedSoFar), ZERO),
              line.netBeforeBillDiscount,
            ),
          );
        } else {
          allocatedBillDiscount = roundMoney(
            Prisma.Decimal.min(
              cappedBillDiscount
                .mul(line.netBeforeBillDiscount)
                .div(totalNetBeforeBillDiscount),
              line.netBeforeBillDiscount,
            ),
          );
          allocatedSoFar = allocatedSoFar.add(allocatedBillDiscount);
        }
      }

      const totalLineDiscount = roundMoney(
        line.lineDiscount.add(allocatedBillDiscount),
      );
      const taxableAmount = roundMoney(
        line.netBeforeBillDiscount.sub(allocatedBillDiscount),
      );
      const taxAmount = roundMoney(
        taxableAmount.mul(line.taxRate).div(HUNDRED),
      );
      const lineTotal = roundMoney(taxableAmount.add(taxAmount));

      return {
        quantity: line.quantity,
        unitCost: line.unitCost,
        lineSubtotal: line.lineSubtotal,
        lineDiscount: line.lineDiscount,
        allocatedBillDiscount,
        totalLineDiscount,
        taxableAmount,
        taxRate: line.taxRate,
        taxAmount,
        lineTotal,
      };
    },
  );

  const subtotal = roundMoney(
    computedItems.reduce((sum, line) => sum.add(line.lineSubtotal), ZERO),
  );
  const itemDiscountTotal = roundMoney(
    computedItems.reduce((sum, line) => sum.add(line.lineDiscount), ZERO),
  );
  const discountAmount = roundMoney(
    itemDiscountTotal.add(cappedBillDiscount),
  );
  const taxableAmount = roundMoney(
    computedItems.reduce((sum, line) => sum.add(line.taxableAmount), ZERO),
  );
  const taxAmount = roundMoney(
    computedItems.reduce((sum, line) => sum.add(line.taxAmount), ZERO),
  );
  const grandTotal = roundMoney(
    computedItems.reduce((sum, line) => sum.add(line.lineTotal), ZERO),
  );

  const gstSplit = splitGstAmount(taxAmount, input.taxType);

  let effectivePaid: Prisma.Decimal;

  const hasExplicitPaidAmount =
    input.paidAmount !== undefined && input.paidAmount !== null;

  if (input.paymentMode === 'CREDIT' && !hasExplicitPaidAmount) {
    effectivePaid = ZERO;
  } else if (!hasExplicitPaidAmount) {
    effectivePaid = grandTotal;
  } else {
    const tendered = roundMoney(
      Prisma.Decimal.max(toDecimal(input.paidAmount), ZERO),
    );
    effectivePaid = Prisma.Decimal.min(tendered, grandTotal);
  }

  const balanceDue = roundMoney(grandTotal.sub(effectivePaid));

  let status: InvoiceStatus;
  if (balanceDue.eq(ZERO)) {
    status = 'PAID';
  } else if (effectivePaid.eq(ZERO)) {
    status = 'UNPAID';
  } else {
    status = 'PARTIAL';
  }

  return {
    items: computedItems,
    subtotal,
    itemDiscountTotal,
    billDiscount: cappedBillDiscount,
    discountAmount,
    taxableAmount,
    taxAmount,
    grandTotal,
    cgstAmount: gstSplit.cgstAmount,
    sgstAmount: gstSplit.sgstAmount,
    igstAmount: gstSplit.igstAmount,
    effectivePaid,
    balanceDue,
    status,
    taxType: input.taxType,
  };
}

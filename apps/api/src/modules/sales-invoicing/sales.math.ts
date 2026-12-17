import { InvoiceStatus, PaymentMode, Prisma } from '@prisma/client';

export type GstType = 'INTRA_STATE' | 'INTER_STATE';

export type DecimalInput = Prisma.Decimal | string | number;

export interface SalesInvoiceLineInput {
  quantity: DecimalInput;
  unitPrice: DecimalInput;
  discountAmount?: DecimalInput | null;
  taxRate?: DecimalInput | null;
  costPriceSnapshot?: DecimalInput | null;
}

export interface ComputeSalesInvoiceTotalsInput {
  items: SalesInvoiceLineInput[];
  invoiceDiscount?: DecimalInput | null;
  taxType: GstType;
  paymentMode: PaymentMode;
  paidAmount?: DecimalInput | null;
}

export interface ComputedSalesInvoiceLine {
  quantity: Prisma.Decimal;
  unitPrice: Prisma.Decimal;
  costPriceSnapshot: Prisma.Decimal;
  lineSubtotal: Prisma.Decimal;
  lineDiscount: Prisma.Decimal;
  allocatedInvoiceDiscount: Prisma.Decimal;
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

export interface ComputedSalesInvoiceTotals extends GstSplit {
  items: ComputedSalesInvoiceLine[];
  subtotal: Prisma.Decimal;
  itemDiscountTotal: Prisma.Decimal;
  invoiceDiscount: Prisma.Decimal;
  discountAmount: Prisma.Decimal;
  taxableAmount: Prisma.Decimal;
  taxAmount: Prisma.Decimal;
  grandTotal: Prisma.Decimal;
  effectivePaid: Prisma.Decimal;
  changeAmount: Prisma.Decimal;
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
  customerStateCode?: string | null,
  explicitGstType?: GstType | null,
): GstType {
  if (explicitGstType) {
    return explicitGstType;
  }

  const normalizedBusiness = businessStateCode?.trim().toUpperCase();
  const normalizedCustomer = customerStateCode?.trim().toUpperCase();

  if (
    normalizedBusiness &&
    normalizedCustomer &&
    normalizedBusiness !== normalizedCustomer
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

export function computeSalesInvoiceTotals(
  input: ComputeSalesInvoiceTotalsInput,
): ComputedSalesInvoiceTotals {
  const preliminary = input.items.map((item) => {
    const quantity = toDecimal(item.quantity).toDecimalPlaces(
      3,
      Prisma.Decimal.ROUND_HALF_UP,
    );
    const unitPrice = roundMoney(toDecimal(item.unitPrice));
    const costPriceSnapshot = roundMoney(toDecimal(item.costPriceSnapshot));
    const taxRate = roundMoney(toDecimal(item.taxRate));
    const rawItemDiscount = Prisma.Decimal.max(
      toDecimal(item.discountAmount),
      ZERO,
    );

    const lineSubtotal = roundMoney(quantity.mul(unitPrice));
    const lineDiscount = roundMoney(
      Prisma.Decimal.min(rawItemDiscount, lineSubtotal),
    );
    const netBeforeInvoiceDiscount = lineSubtotal.sub(lineDiscount);

    return {
      quantity,
      unitPrice,
      costPriceSnapshot,
      taxRate,
      lineSubtotal,
      lineDiscount,
      netBeforeInvoiceDiscount,
    };
  });

  const totalNetBeforeInvoiceDiscount = preliminary.reduce(
    (sum, line) => sum.add(line.netBeforeInvoiceDiscount),
    ZERO,
  );

  const rawInvoiceDiscount = Prisma.Decimal.max(
    toDecimal(input.invoiceDiscount),
    ZERO,
  );
  const cappedInvoiceDiscount = roundMoney(
    Prisma.Decimal.min(rawInvoiceDiscount, totalNetBeforeInvoiceDiscount),
  );

  let lastPositiveNetIndex = -1;
  for (let i = preliminary.length - 1; i >= 0; i -= 1) {
    if (preliminary[i].netBeforeInvoiceDiscount.gt(ZERO)) {
      lastPositiveNetIndex = i;
      break;
    }
  }

  let allocatedSoFar = ZERO;
  const computedItems: ComputedSalesInvoiceLine[] = preliminary.map(
    (line, index) => {
      let allocatedInvoiceDiscount = ZERO;

      if (
        cappedInvoiceDiscount.gt(ZERO) &&
        totalNetBeforeInvoiceDiscount.gt(ZERO) &&
        line.netBeforeInvoiceDiscount.gt(ZERO)
      ) {
        if (index === lastPositiveNetIndex) {
          allocatedInvoiceDiscount = roundMoney(
            Prisma.Decimal.min(
              Prisma.Decimal.max(cappedInvoiceDiscount.sub(allocatedSoFar), ZERO),
              line.netBeforeInvoiceDiscount,
            ),
          );
        } else {
          allocatedInvoiceDiscount = roundMoney(
            Prisma.Decimal.min(
              cappedInvoiceDiscount
                .mul(line.netBeforeInvoiceDiscount)
                .div(totalNetBeforeInvoiceDiscount),
              line.netBeforeInvoiceDiscount,
            ),
          );
          allocatedSoFar = allocatedSoFar.add(allocatedInvoiceDiscount);
        }
      }

      const totalLineDiscount = roundMoney(
        line.lineDiscount.add(allocatedInvoiceDiscount),
      );
      const taxableAmount = roundMoney(
        line.netBeforeInvoiceDiscount.sub(allocatedInvoiceDiscount),
      );
      const taxAmount = roundMoney(
        taxableAmount.mul(line.taxRate).div(HUNDRED),
      );
      const lineTotal = roundMoney(taxableAmount.add(taxAmount));

      return {
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        costPriceSnapshot: line.costPriceSnapshot,
        lineSubtotal: line.lineSubtotal,
        lineDiscount: line.lineDiscount,
        allocatedInvoiceDiscount,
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
    itemDiscountTotal.add(cappedInvoiceDiscount),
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
  let changeAmount: Prisma.Decimal;

  const hasExplicitPaidAmount =
    input.paidAmount !== undefined && input.paidAmount !== null;

  if (input.paymentMode === 'CREDIT' && !hasExplicitPaidAmount) {
    effectivePaid = ZERO;
    changeAmount = ZERO;
  } else if (!hasExplicitPaidAmount) {
    effectivePaid = grandTotal;
    changeAmount = ZERO;
  } else {
    const tendered = roundMoney(
      Prisma.Decimal.max(toDecimal(input.paidAmount), ZERO),
    );
    effectivePaid = Prisma.Decimal.min(tendered, grandTotal);
    changeAmount = roundMoney(
      Prisma.Decimal.max(ZERO, tendered.sub(grandTotal)),
    );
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
    invoiceDiscount: cappedInvoiceDiscount,
    discountAmount,
    taxableAmount,
    taxAmount,
    grandTotal,
    cgstAmount: gstSplit.cgstAmount,
    sgstAmount: gstSplit.sgstAmount,
    igstAmount: gstSplit.igstAmount,
    effectivePaid,
    changeAmount,
    balanceDue,
    status,
    taxType: input.taxType,
  };
}

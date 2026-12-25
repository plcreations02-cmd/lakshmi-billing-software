import { Prisma } from '@prisma/client';
import {
  DecimalInput,
  determineGstType,
  getIndianFiscalYear,
  GstType,
  splitGstAmount,
} from '../sales-invoicing/sales.math';

export { DecimalInput, determineGstType, getIndianFiscalYear, GstType, splitGstAmount };

export interface DocumentLineInput {
  quantity: DecimalInput;
  unitPrice: DecimalInput;
  discountAmount?: DecimalInput | null;
  taxRate?: DecimalInput | null;
}

export interface ComputeDocumentTotalsInput {
  items: DocumentLineInput[];
  invoiceDiscount?: DecimalInput | null;
  taxType: GstType;
  applyRoundOff?: boolean;
}

export interface ComputedDocumentLine {
  quantity: Prisma.Decimal;
  unitPrice: Prisma.Decimal;
  lineSubtotal: Prisma.Decimal;
  lineDiscount: Prisma.Decimal;
  allocatedInvoiceDiscount: Prisma.Decimal;
  totalLineDiscount: Prisma.Decimal;
  taxableAmount: Prisma.Decimal;
  taxRate: Prisma.Decimal;
  taxAmount: Prisma.Decimal;
  lineTotal: Prisma.Decimal;
}

export interface ComputedDocumentTotals {
  items: ComputedDocumentLine[];
  subtotal: Prisma.Decimal;
  itemDiscountTotal: Prisma.Decimal;
  invoiceDiscount: Prisma.Decimal;
  discountAmount: Prisma.Decimal;
  taxableAmount: Prisma.Decimal;
  cgstAmount: Prisma.Decimal;
  sgstAmount: Prisma.Decimal;
  igstAmount: Prisma.Decimal;
  taxAmount: Prisma.Decimal;
  roundOff: Prisma.Decimal;
  grandTotal: Prisma.Decimal;
  taxType: GstType;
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

export function formatMoney(value: DecimalInput): string {
  return toDecimal(value).toFixed(2);
}

export function formatQty(value: DecimalInput): string {
  return toDecimal(value).toFixed(3);
}

export function isQuotationExpired(
  validUntil: Date | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!validUntil) {
    return false;
  }
  return validUntil.getTime() < now.getTime();
}

export function computeDocumentTotals(
  input: ComputeDocumentTotalsInput,
): ComputedDocumentTotals {
  const preliminary = input.items.map((item) => {
    const quantity = toDecimal(item.quantity).toDecimalPlaces(
      3,
      Prisma.Decimal.ROUND_HALF_UP,
    );
    const unitPrice = roundMoney(toDecimal(item.unitPrice));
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
  const computedItems: ComputedDocumentLine[] = preliminary.map(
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
              Prisma.Decimal.max(
                cappedInvoiceDiscount.sub(allocatedSoFar),
                ZERO,
              ),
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
  const gstSplit = splitGstAmount(taxAmount, input.taxType);

  const rawGrandTotal = roundMoney(
    computedItems.reduce((sum, line) => sum.add(line.lineTotal), ZERO),
  );

  let roundOff = ZERO;
  let grandTotal = rawGrandTotal;

  if (input.applyRoundOff) {
    const roundedNearestRupee = rawGrandTotal.toDecimalPlaces(
      0,
      Prisma.Decimal.ROUND_HALF_UP,
    );
    roundOff = roundMoney(roundedNearestRupee.sub(rawGrandTotal));
    grandTotal = roundMoney(roundedNearestRupee);
  }

  return {
    items: computedItems,
    subtotal,
    itemDiscountTotal,
    invoiceDiscount: cappedInvoiceDiscount,
    discountAmount,
    taxableAmount,
    cgstAmount: gstSplit.cgstAmount,
    sgstAmount: gstSplit.sgstAmount,
    igstAmount: gstSplit.igstAmount,
    taxAmount,
    roundOff,
    grandTotal,
    taxType: input.taxType,
  };
}

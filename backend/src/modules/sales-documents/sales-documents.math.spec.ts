import {
  computeDocumentTotals,
  formatMoney,
  formatQty,
  isQuotationExpired,
} from './sales-documents.math';

describe('sales-documents.math', () => {
  it('computes intra-state CGST/SGST totals with line and invoice discounts accurately', () => {
    const result = computeDocumentTotals({
      items: [
        {
          quantity: '2.000',
          unitPrice: '500.00',
          discountAmount: '100.00',
          taxRate: '18.00',
        },
        {
          quantity: '3.000',
          unitPrice: '200.00',
          discountAmount: '0.00',
          taxRate: '5.00',
        },
      ],
      invoiceDiscount: '150.00',
      taxType: 'INTRA_STATE',
      applyRoundOff: false,
    });

    // Line 1: subtotal 1000.00, lineDiscount 100.00, net 900.00
    // Line 2: subtotal 600.00, lineDiscount 0.00, net 600.00
    // Total net = 1500.00; invoiceDiscount 150.00 -> 90.00 to line 1, 60.00 to line 2
    // Line 1 taxable = 810.00, tax 18% = 145.80, total = 955.80
    // Line 2 taxable = 540.00, tax 5% = 27.00, total = 567.00
    // Total tax = 172.80 -> CGST 86.40, SGST 86.40, IGST 0.00
    // Grand total = 1522.80
    expect(formatMoney(result.subtotal)).toBe('1600.00');
    expect(formatMoney(result.itemDiscountTotal)).toBe('100.00');
    expect(formatMoney(result.invoiceDiscount)).toBe('150.00');
    expect(formatMoney(result.discountAmount)).toBe('250.00');
    expect(formatMoney(result.taxableAmount)).toBe('1350.00');
    expect(formatMoney(result.taxAmount)).toBe('172.80');
    expect(formatMoney(result.cgstAmount)).toBe('86.40');
    expect(formatMoney(result.sgstAmount)).toBe('86.40');
    expect(formatMoney(result.igstAmount)).toBe('0.00');
    expect(formatMoney(result.roundOff)).toBe('0.00');
    expect(formatMoney(result.grandTotal)).toBe('1522.80');
    expect(formatMoney(result.items[0].allocatedInvoiceDiscount)).toBe('90.00');
    expect(formatMoney(result.items[1].allocatedInvoiceDiscount)).toBe('60.00');
  });

  it('computes inter-state IGST and nearest-rupee round-off when applyRoundOff is true', () => {
    const result = computeDocumentTotals({
      items: [
        {
          quantity: '1.000',
          unitPrice: '101.00',
          discountAmount: '0.00',
          taxRate: '18.00',
        },
      ],
      invoiceDiscount: '0.00',
      taxType: 'INTER_STATE',
      applyRoundOff: true,
    });

    // Taxable = 101.00, IGST 18% = 18.18, rawGrandTotal = 119.18
    // Nearest rupee = 119.00, roundOff = -0.18
    expect(formatMoney(result.taxableAmount)).toBe('101.00');
    expect(formatMoney(result.cgstAmount)).toBe('0.00');
    expect(formatMoney(result.sgstAmount)).toBe('0.00');
    expect(formatMoney(result.igstAmount)).toBe('18.18');
    expect(formatMoney(result.roundOff)).toBe('-0.18');
    expect(formatMoney(result.grandTotal)).toBe('119.00');
  });

  it('rounds up at .50 when applyRoundOff is true', () => {
    const result = computeDocumentTotals({
      items: [
        {
          quantity: '1.000',
          unitPrice: '100.00',
          discountAmount: '0.00',
          taxRate: '5.50',
        },
      ],
      invoiceDiscount: '0.00',
      taxType: 'INTRA_STATE',
      applyRoundOff: true,
    });

    // 100.00 + 5.50 = 105.50 -> rounded to 106.00, roundOff = +0.50
    expect(formatMoney(result.roundOff)).toBe('0.50');
    expect(formatMoney(result.grandTotal)).toBe('106.00');
  });

  it('caps discounts so taxable amount never goes negative', () => {
    const result = computeDocumentTotals({
      items: [
        {
          quantity: '1.000',
          unitPrice: '100.00',
          discountAmount: '150.00',
          taxRate: '18.00',
        },
      ],
      invoiceDiscount: '50.00',
      taxType: 'INTRA_STATE',
      applyRoundOff: false,
    });

    expect(formatMoney(result.itemDiscountTotal)).toBe('100.00');
    expect(formatMoney(result.invoiceDiscount)).toBe('0.00');
    expect(formatMoney(result.taxableAmount)).toBe('0.00');
    expect(formatMoney(result.grandTotal)).toBe('0.00');
  });

  it('formats quantities to 3 decimals and evaluates quotation expiry accurately', () => {
    expect(formatQty('2.5')).toBe('2.500');
    expect(formatMoney('42')).toBe('42.00');

    const now = new Date('2026-12-25T10:00:00.000Z');
    expect(isQuotationExpired(null, now)).toBe(false);
    expect(isQuotationExpired(undefined, now)).toBe(false);
    expect(isQuotationExpired(new Date('2026-12-24T23:59:59.000Z'), now)).toBe(
      true,
    );
    expect(isQuotationExpired(new Date('2026-12-26T00:00:00.000Z'), now)).toBe(
      false,
    );
  });
});

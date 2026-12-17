import { Prisma } from '@prisma/client';
import {
  computeSalesInvoiceTotals,
  determineGstType,
  getIndianFiscalYear,
  splitGstAmount,
} from './sales.math';

describe('sales.math', () => {
  it('computes intra-state GST split (CGST/SGST) with odd paise rounding', () => {
    const result = computeSalesInvoiceTotals({
      items: [
        {
          quantity: '1.000',
          unitPrice: '33.35',
          discountAmount: '0.00',
          taxRate: '5.00',
          costPriceSnapshot: '20.00',
        },
      ],
      invoiceDiscount: '0.00',
      taxType: 'INTRA_STATE',
      paymentMode: 'UPI',
    });

    // 33.35 * 5% = 1.6675 -> 1.67; CGST = 0.84, SGST = 0.83
    expect(result.subtotal.toFixed(2)).toBe('33.35');
    expect(result.taxAmount.toFixed(2)).toBe('1.67');
    expect(result.cgstAmount.toFixed(2)).toBe('0.84');
    expect(result.sgstAmount.toFixed(2)).toBe('0.83');
    expect(result.igstAmount.toFixed(2)).toBe('0.00');
    expect(result.grandTotal.toFixed(2)).toBe('35.02');
    expect(result.effectivePaid.toFixed(2)).toBe('35.02');
    expect(result.balanceDue.toFixed(2)).toBe('0.00');
    expect(result.status).toBe('PAID');
  });

  it('computes inter-state GST as IGST with zero CGST/SGST', () => {
    const result = computeSalesInvoiceTotals({
      items: [
        {
          quantity: '2.000',
          unitPrice: '500.00',
          discountAmount: '50.00',
          taxRate: '18.00',
          costPriceSnapshot: '350.00',
        },
      ],
      invoiceDiscount: '0.00',
      taxType: 'INTER_STATE',
      paymentMode: 'BANK_TRANSFER',
    });

    // subtotal 1000, discount 50, taxable 950, tax 171, grandTotal 1121
    expect(result.subtotal.toFixed(2)).toBe('1000.00');
    expect(result.discountAmount.toFixed(2)).toBe('50.00');
    expect(result.taxableAmount.toFixed(2)).toBe('950.00');
    expect(result.taxAmount.toFixed(2)).toBe('171.00');
    expect(result.igstAmount.toFixed(2)).toBe('171.00');
    expect(result.cgstAmount.toFixed(2)).toBe('0.00');
    expect(result.sgstAmount.toFixed(2)).toBe('0.00');
    expect(result.grandTotal.toFixed(2)).toBe('1121.00');
  });

  it('distributes invoiceDiscount pro-rata with rounding remainder on the last line', () => {
    const result = computeSalesInvoiceTotals({
      items: [
        { quantity: '1', unitPrice: '100.00', discountAmount: '0.00', taxRate: '12.00' },
        { quantity: '1', unitPrice: '100.00', discountAmount: '0.00', taxRate: '12.00' },
        { quantity: '1', unitPrice: '100.00', discountAmount: '0.00', taxRate: '12.00' },
      ],
      invoiceDiscount: '10.00',
      taxType: 'INTRA_STATE',
      paymentMode: 'CASH',
    });

    expect(result.items[0].allocatedInvoiceDiscount.toFixed(2)).toBe('3.33');
    expect(result.items[1].allocatedInvoiceDiscount.toFixed(2)).toBe('3.33');
    expect(result.items[2].allocatedInvoiceDiscount.toFixed(2)).toBe('3.34');
    expect(result.invoiceDiscount.toFixed(2)).toBe('10.00');
    expect(result.taxableAmount.toFixed(2)).toBe('290.00');
    // Line taxes: 96.67*12%=11.60, 96.67*12%=11.60, 96.66*12%=11.60 => 34.80
    expect(result.taxAmount.toFixed(2)).toBe('34.80');
    expect(result.grandTotal.toFixed(2)).toBe('324.80');
  });

  it('caps line discount at lineSubtotal and invoiceDiscount at total net', () => {
    const result = computeSalesInvoiceTotals({
      items: [
        { quantity: '1', unitPrice: '100.00', discountAmount: '250.00', taxRate: '18.00' },
        { quantity: '1', unitPrice: '50.00', discountAmount: '0.00', taxRate: '18.00' },
      ],
      invoiceDiscount: '100.00',
      taxType: 'INTRA_STATE',
      paymentMode: 'CASH',
    });

    expect(result.items[0].lineDiscount.toFixed(2)).toBe('100.00');
    expect(result.items[0].taxableAmount.toFixed(2)).toBe('0.00');
    expect(result.invoiceDiscount.toFixed(2)).toBe('50.00');
    expect(result.items[1].allocatedInvoiceDiscount.toFixed(2)).toBe('50.00');
    expect(result.taxableAmount.toFixed(2)).toBe('0.00');
    expect(result.grandTotal.toFixed(2)).toBe('0.00');
    expect(result.status).toBe('PAID');
  });

  it('handles CREDIT unpaid, partial payment, and cash overpayment changeAmount', () => {
    const creditUnpaid = computeSalesInvoiceTotals({
      items: [{ quantity: '2', unitPrice: '250.00', taxRate: '0.00' }],
      taxType: 'INTRA_STATE',
      paymentMode: 'CREDIT',
    });
    expect(creditUnpaid.effectivePaid.toFixed(2)).toBe('0.00');
    expect(creditUnpaid.balanceDue.toFixed(2)).toBe('500.00');
    expect(creditUnpaid.changeAmount.toFixed(2)).toBe('0.00');
    expect(creditUnpaid.status).toBe('UNPAID');

    const partial = computeSalesInvoiceTotals({
      items: [{ quantity: '2', unitPrice: '250.00', taxRate: '0.00' }],
      taxType: 'INTRA_STATE',
      paymentMode: 'UPI',
      paidAmount: '200.00',
    });
    expect(partial.effectivePaid.toFixed(2)).toBe('200.00');
    expect(partial.balanceDue.toFixed(2)).toBe('300.00');
    expect(partial.changeAmount.toFixed(2)).toBe('0.00');
    expect(partial.status).toBe('PARTIAL');

    const overpaid = computeSalesInvoiceTotals({
      items: [{ quantity: '1', unitPrice: '450.00', taxRate: '0.00' }],
      taxType: 'INTRA_STATE',
      paymentMode: 'CASH',
      paidAmount: '500.00',
    });
    expect(overpaid.effectivePaid.toFixed(2)).toBe('450.00');
    expect(overpaid.balanceDue.toFixed(2)).toBe('0.00');
    expect(overpaid.changeAmount.toFixed(2)).toBe('50.00');
    expect(overpaid.status).toBe('PAID');
  });

  it('determines GST type and Indian fiscal year accurately', () => {
    expect(determineGstType('29', '29')).toBe('INTRA_STATE');
    expect(determineGstType('29', '27')).toBe('INTER_STATE');
    expect(determineGstType('29', null)).toBe('INTRA_STATE');
    expect(determineGstType('29', '29', 'INTER_STATE')).toBe('INTER_STATE');

    expect(getIndianFiscalYear(new Date('2026-04-01T00:00:00.000Z'))).toBe('2026-27');
    expect(getIndianFiscalYear(new Date('2026-03-31T23:59:59.000Z'))).toBe('2025-26');
    expect(splitGstAmount(new Prisma.Decimal('18.01'), 'INTRA_STATE').cgstAmount.toFixed(2)).toBe('9.01');
  });
});

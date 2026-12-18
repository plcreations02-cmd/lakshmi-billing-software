import { Prisma } from '@prisma/client';
import {
  computeSalesReturnsSummary,
  computeSalesReturnTotals,
} from './sales-returns.math';

describe('sales-returns.math', () => {
  describe('computeSalesReturnTotals', () => {
    it('computes exact full-line INTRA_STATE return with CGST/SGST split and REFUND settlement', () => {
      const result = computeSalesReturnTotals({
        originalInvoice: {
          subtotal: '1000.00',
          discountAmount: '100.00',
          taxAmount: '162.00',
          totalAmount: '1062.00',
          items: [{ discountAmount: '100.00' }],
        },
        items: [
          {
            originalItem: {
              id: 'item-1',
              productId: 'prod-1',
              quantity: '2.000',
              unitPrice: '500.00',
              discountAmount: '100.00',
              taxRate: '18.00',
              taxAmount: '162.00',
              lineTotal: '1062.00',
              costPriceSnapshot: '350.00',
            },
            quantity: '2.000',
            condition: 'SALEABLE',
            reason: 'UNOPENED',
          },
        ],
        gstType: 'INTRA_STATE',
        settlementType: 'REFUND',
      });

      expect(result.subtotal.toFixed(2)).toBe('1000.00');
      expect(result.discountAmount.toFixed(2)).toBe('100.00');
      expect(result.taxableAmount.toFixed(2)).toBe('900.00');
      expect(result.taxAmount.toFixed(2)).toBe('162.00');
      expect(result.cgstAmount.toFixed(2)).toBe('81.00');
      expect(result.sgstAmount.toFixed(2)).toBe('81.00');
      expect(result.igstAmount.toFixed(2)).toBe('0.00');
      expect(result.totalAmount.toFixed(2)).toBe('1062.00');
      expect(result.refundAmount.toFixed(2)).toBe('1062.00');
      expect(result.creditAmount.toFixed(2)).toBe('0.00');
      expect(result.items[0].costPriceSnapshot.toFixed(2)).toBe('350.00');
    });

    it('computes pro-rata partial return with INTER_STATE IGST and CUSTOMER_CREDIT settlement', () => {
      const result = computeSalesReturnTotals({
        originalInvoice: {
          subtotal: '1500.00',
          discountAmount: '150.00',
          taxAmount: '162.00',
          totalAmount: '1512.00',
          items: [{ discountAmount: '150.00' }],
        },
        items: [
          {
            originalItem: {
              id: 'item-1',
              productId: 'prod-1',
              quantity: '3.000',
              unitPrice: '500.00',
              discountAmount: '150.00',
              taxRate: '12.00',
              taxAmount: '162.00',
              lineTotal: '1512.00',
              costPriceSnapshot: '300.00',
            },
            quantity: '1.000',
            condition: 'DAMAGED',
            reason: 'DAMAGED',
          },
        ],
        gstType: 'INTER_STATE',
        settlementType: 'CUSTOMER_CREDIT',
      });

      // 1 of 3: subtotal = 500, pro-rata discount = 50, taxable = 450, tax @ 12% = 54, total = 504
      expect(result.subtotal.toFixed(2)).toBe('500.00');
      expect(result.discountAmount.toFixed(2)).toBe('50.00');
      expect(result.taxableAmount.toFixed(2)).toBe('450.00');
      expect(result.taxAmount.toFixed(2)).toBe('54.00');
      expect(result.cgstAmount.toFixed(2)).toBe('0.00');
      expect(result.sgstAmount.toFixed(2)).toBe('0.00');
      expect(result.igstAmount.toFixed(2)).toBe('54.00');
      expect(result.totalAmount.toFixed(2)).toBe('504.00');
      expect(result.refundAmount.toFixed(2)).toBe('0.00');
      expect(result.creditAmount.toFixed(2)).toBe('504.00');
    });

    it('allocates proportional share of unallocated invoice-level discount', () => {
      const result = computeSalesReturnTotals({
        originalInvoice: {
          subtotal: '1000.00',
          discountAmount: '100.00',
          taxAmount: '45.00',
          totalAmount: '945.00',
          items: [{ discountAmount: '0.00' }, { discountAmount: '0.00' }],
        },
        items: [
          {
            originalItem: {
              id: 'item-1',
              productId: 'prod-1',
              quantity: '2.000',
              unitPrice: '250.00',
              discountAmount: '0.00',
              taxRate: '5.00',
              taxAmount: '25.00',
              lineTotal: '525.00',
              costPriceSnapshot: '200.00',
            },
            quantity: '1.000',
            condition: 'SALEABLE',
          },
        ],
        gstType: 'INTRA_STATE',
        settlementType: 'REFUND',
      });

      // lineSubtotal = 250; unallocated invoice discount = 100 on 1000 => 25% share = 25.00
      // taxable = 225.00; tax @ 5% = 11.25; total = 236.25
      expect(result.subtotal.toFixed(2)).toBe('250.00');
      expect(result.discountAmount.toFixed(2)).toBe('25.00');
      expect(result.taxableAmount.toFixed(2)).toBe('225.00');
      expect(result.taxAmount.toFixed(2)).toBe('11.25');
      expect(result.cgstAmount.toFixed(2)).toBe('5.63');
      expect(result.sgstAmount.toFixed(2)).toBe('5.62');
      expect(result.totalAmount.toFixed(2)).toBe('236.25');
    });

    it('rejects zero-value return total', () => {
      expect(() =>
        computeSalesReturnTotals({
          originalInvoice: {
            subtotal: '100.00',
            discountAmount: '100.00',
            taxAmount: '0.00',
            totalAmount: '0.00',
            items: [{ discountAmount: '100.00' }],
          },
          items: [
            {
              originalItem: {
                id: 'item-1',
                productId: 'prod-1',
                quantity: '1.000',
                unitPrice: '100.00',
                discountAmount: '100.00',
                taxRate: '0.00',
                taxAmount: '0.00',
                lineTotal: '0.00',
                costPriceSnapshot: '50.00',
              },
              quantity: '1.000',
              condition: 'SALEABLE',
            },
          ],
          gstType: 'INTRA_STATE',
          settlementType: 'REFUND',
        }),
      ).toThrow('Sales return total amount must be greater than zero');
    });

    it('rejects return quantity exceeding original invoice item quantity', () => {
      expect(() =>
        computeSalesReturnTotals({
          originalInvoice: {
            subtotal: '100.00',
            discountAmount: '0.00',
            taxAmount: '0.00',
            totalAmount: '100.00',
          },
          items: [
            {
              originalItem: {
                id: 'item-1',
                productId: 'prod-1',
                quantity: '2.000',
                unitPrice: '50.00',
                discountAmount: '0.00',
                taxRate: '0.00',
                taxAmount: '0.00',
                lineTotal: '100.00',
                costPriceSnapshot: '30.00',
              },
              quantity: '3.000',
              condition: 'SALEABLE',
            },
          ],
          gstType: 'INTRA_STATE',
          settlementType: 'REFUND',
        }),
      ).toThrow('Return quantity cannot exceed original invoice item quantity');
    });
  });

  describe('computeSalesReturnsSummary', () => {
    it('aggregates counts, approved financial KPIs, stock conditions, current month value, and reason breakdown', () => {
      const now = new Date('2026-12-17T10:00:00.000Z');
      const summary = computeSalesReturnsSummary(
        [
          {
            status: 'APPROVED',
            reason: 'DEFECTIVE',
            totalAmount: new Prisma.Decimal('600.00'),
            refundAmount: new Prisma.Decimal('600.00'),
            creditAmount: new Prisma.Decimal('0.00'),
            taxAmount: new Prisma.Decimal('90.00'),
            returnedAt: new Date('2026-12-10T10:00:00.000Z'),
            items: [
              { quantity: '2.000', condition: 'SALEABLE' },
              { quantity: '1.000', condition: 'DAMAGED' },
            ],
          },
          {
            status: 'APPROVED',
            reason: 'DAMAGED',
            totalAmount: new Prisma.Decimal('400.00'),
            refundAmount: new Prisma.Decimal('0.00'),
            creditAmount: new Prisma.Decimal('400.00'),
            taxAmount: new Prisma.Decimal('60.00'),
            returnedAt: new Date('2026-11-20T10:00:00.000Z'),
            items: [{ quantity: '2.000', condition: 'DAMAGED' }],
          },
          {
            status: 'PENDING',
            reason: 'UNOPENED',
            totalAmount: new Prisma.Decimal('500.00'),
            refundAmount: new Prisma.Decimal('500.00'),
            creditAmount: new Prisma.Decimal('0.00'),
            taxAmount: new Prisma.Decimal('50.00'),
            returnedAt: new Date('2026-12-15T10:00:00.000Z'),
            items: [{ quantity: '5.000', condition: 'SALEABLE' }],
          },
          {
            status: 'CANCELLED',
            reason: 'OTHER',
            totalAmount: new Prisma.Decimal('300.00'),
            refundAmount: new Prisma.Decimal('300.00'),
            creditAmount: new Prisma.Decimal('0.00'),
            taxAmount: new Prisma.Decimal('30.00'),
            returnedAt: new Date('2026-12-16T10:00:00.000Z'),
            items: [{ quantity: '3.000', condition: 'SALEABLE' }],
          },
        ],
        now,
      );

      expect(summary.totalReturns).toBe(4);
      expect(summary.approvedReturnsCount).toBe(2);
      expect(summary.pendingReturnsCount).toBe(1);
      expect(summary.cancelledReturnsCount).toBe(1);
      expect(summary.totalReturnValue).toBe('1000.00');
      expect(summary.totalRefundAmount).toBe('600.00');
      expect(summary.totalCreditAmount).toBe('400.00');
      expect(summary.totalTaxReversed).toBe('150.00');
      expect(summary.saleableRestockedQty).toBe('2.000');
      expect(summary.damagedQty).toBe('3.000');
      expect(summary.currentMonthReturnValue).toBe('600.00');
      expect(summary.reasonBreakdown).toEqual([
        { reason: 'DEFECTIVE', count: 1, amount: '600.00', percentage: 60 },
        { reason: 'DAMAGED', count: 1, amount: '400.00', percentage: 40 },
      ]);
    });
  });
});

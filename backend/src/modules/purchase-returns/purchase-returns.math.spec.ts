import {
  computePurchaseReturnsSummary,
  computePurchaseReturnTotals,
} from './purchase-returns.math';

describe('purchase-returns.math', () => {
  describe('computePurchaseReturnTotals', () => {
    it('computes exact full-line INTRA_STATE return with CGST/SGST split and SUPPLIER_REFUND settlement', () => {
      const result = computePurchaseReturnTotals({
        originalBill: {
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
              unitCost: '500.00',
              discountAmount: '100.00',
              taxRate: '18.00',
              taxAmount: '162.00',
              lineTotal: '1062.00',
              batchNumber: 'B-001',
            },
            quantity: '2.000',
            condition: 'SALEABLE',
            reason: 'EXCESS_STOCK',
          },
        ],
        gstType: 'INTRA_STATE',
        settlementType: 'SUPPLIER_REFUND',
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
      expect(result.remainingCreditAmount.toFixed(2)).toBe('0.00');
      expect(result.items[0].costPriceSnapshot.toFixed(2)).toBe('500.00');
      expect(result.items[0].batchNumber).toBe('B-001');
    });

    it('computes pro-rata partial return with INTER_STATE IGST and SUPPLIER_CREDIT settlement', () => {
      const result = computePurchaseReturnTotals({
        originalBill: {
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
              unitCost: '500.00',
              discountAmount: '150.00',
              taxRate: '12.00',
              taxAmount: '162.00',
              lineTotal: '1512.00',
            },
            quantity: '1.000',
            condition: 'DAMAGED',
            reason: 'DAMAGED',
          },
        ],
        gstType: 'INTER_STATE',
        settlementType: 'SUPPLIER_CREDIT',
      });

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
      expect(result.remainingCreditAmount.toFixed(2)).toBe('504.00');
    });

    it('allocates proportional share of unallocated bill-level discount', () => {
      const result = computePurchaseReturnTotals({
        originalBill: {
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
              unitCost: '250.00',
              discountAmount: '0.00',
              taxRate: '5.00',
              taxAmount: '25.00',
              lineTotal: '525.00',
            },
            quantity: '1.000',
            condition: 'SALEABLE',
          },
        ],
        gstType: 'INTRA_STATE',
        settlementType: 'SUPPLIER_CREDIT',
      });

      // lineSubtotal = 250, bill discount share = 100 * (250/1000) = 25, taxable = 225, tax 5% = 11.25
      expect(result.subtotal.toFixed(2)).toBe('250.00');
      expect(result.discountAmount.toFixed(2)).toBe('25.00');
      expect(result.taxableAmount.toFixed(2)).toBe('225.00');
      expect(result.taxAmount.toFixed(2)).toBe('11.25');
      expect(result.totalAmount.toFixed(2)).toBe('236.25');
    });

    it('rejects return quantity exceeding original bill item quantity', () => {
      expect(() =>
        computePurchaseReturnTotals({
          originalBill: {
            subtotal: '200.00',
            discountAmount: '0.00',
            taxAmount: '0.00',
            totalAmount: '200.00',
          },
          items: [
            {
              originalItem: {
                id: 'item-1',
                productId: 'prod-1',
                quantity: '2.000',
                unitCost: '100.00',
                discountAmount: '0.00',
                taxRate: '0.00',
                taxAmount: '0.00',
                lineTotal: '200.00',
              },
              quantity: '3.000',
              condition: 'SALEABLE',
            },
          ],
          gstType: 'INTRA_STATE',
          settlementType: 'SUPPLIER_CREDIT',
        }),
      ).toThrow('Return quantity cannot exceed original purchase bill item quantity');
    });
  });

  describe('computePurchaseReturnsSummary', () => {
    it('aggregates approved returns, remaining credit, deducted vs damaged qty, and reason breakdown', () => {
      const now = new Date('2026-12-17T12:00:00.000Z');
      const summary = computePurchaseReturnsSummary(
        [
          {
            status: 'APPROVED',
            reason: 'EXCESS_STOCK',
            totalAmount: '500.00',
            refundAmount: '0.00',
            creditAmount: '500.00',
            remainingCreditAmount: '300.00',
            taxAmount: '50.00',
            returnedAt: new Date('2026-12-10T10:00:00.000Z'),
            items: [
              { quantity: '2.000', condition: 'SALEABLE' },
              { quantity: '1.000', condition: 'DAMAGED' },
            ],
          },
          {
            status: 'APPROVED',
            reason: 'DAMAGED',
            totalAmount: '500.00',
            refundAmount: '500.00',
            creditAmount: '0.00',
            remainingCreditAmount: '0.00',
            taxAmount: '50.00',
            returnedAt: new Date('2026-11-10T10:00:00.000Z'),
            items: [{ quantity: '3.000', condition: 'DAMAGED' }],
          },
          {
            status: 'PENDING',
            reason: 'WRONG_ITEM',
            totalAmount: '200.00',
            refundAmount: '0.00',
            creditAmount: '200.00',
            remainingCreditAmount: '0.00',
            taxAmount: '20.00',
            returnedAt: new Date('2026-12-12T10:00:00.000Z'),
            items: [{ quantity: '1.000', condition: 'SALEABLE' }],
          },
          {
            status: 'CANCELLED',
            reason: 'OTHER',
            totalAmount: '100.00',
            refundAmount: '100.00',
            creditAmount: '0.00',
            remainingCreditAmount: '0.00',
            taxAmount: '10.00',
            returnedAt: new Date('2026-12-15T10:00:00.000Z'),
            items: [{ quantity: '1.000', condition: 'SALEABLE' }],
          },
        ],
        now,
      );

      expect(summary.totalReturns).toBe(4);
      expect(summary.approvedReturnsCount).toBe(2);
      expect(summary.pendingReturnsCount).toBe(1);
      expect(summary.cancelledReturnsCount).toBe(1);
      expect(summary.totalReturnValue).toBe('1000.00');
      expect(summary.totalRefundAmount).toBe('500.00');
      expect(summary.totalCreditAmount).toBe('500.00');
      expect(summary.remainingCreditTotal).toBe('300.00');
      expect(summary.totalTaxReversed).toBe('100.00');
      expect(summary.saleableDeductedQty).toBe('2.000');
      expect(summary.damagedQty).toBe('4.000');
      expect(summary.currentMonthReturnValue).toBe('500.00');
      expect(summary.reasonBreakdown).toEqual([
        { reason: 'DAMAGED', count: 1, amount: '500.00', percentage: 50 },
        { reason: 'EXCESS_STOCK', count: 1, amount: '500.00', percentage: 50 },
      ]);
    });
  });
});

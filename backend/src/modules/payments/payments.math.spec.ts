import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  computeDocumentStatusAfterPayment,
  computePaymentAllocationSummary,
  getIndianFiscalYear,
} from './payments.math';

describe('payments.math', () => {
  describe('computePaymentAllocationSummary', () => {
    it('computes totalAllocated and unallocatedAmount for multi-document allocation with advance remainder', () => {
      const result = computePaymentAllocationSummary({
        paymentAmount: '2500.00',
        allocations: [
          {
            targetId: 'inv-1',
            amount: '1000.00',
            targetOutstanding: '1000.00',
          },
          {
            targetId: 'inv-2',
            amount: '750.50',
            targetOutstanding: '1200.00',
          },
        ],
      });

      expect(result.paymentAmount.toFixed(2)).toBe('2500.00');
      expect(result.totalAllocated.toFixed(2)).toBe('1750.50');
      expect(result.unallocatedAmount.toFixed(2)).toBe('749.50');
      expect(result.normalizedAllocations).toHaveLength(2);
    });

    it('supports pure advance payment with zero allocations', () => {
      const result = computePaymentAllocationSummary({
        paymentAmount: new Prisma.Decimal('500.00'),
        allocations: [],
      });

      expect(result.totalAllocated.toFixed(2)).toBe('0.00');
      expect(result.unallocatedAmount.toFixed(2)).toBe('500.00');
    });

    it('throws BadRequestException when paymentAmount is <= 0', () => {
      expect(() =>
        computePaymentAllocationSummary({
          paymentAmount: '0.00',
          allocations: [],
        }),
      ).toThrow(BadRequestException);

      expect(() =>
        computePaymentAllocationSummary({
          paymentAmount: '-100.00',
          allocations: [],
        }),
      ).toThrow(BadRequestException);
    });

    it('throws BadRequestException when any allocation amount is <= 0', () => {
      expect(() =>
        computePaymentAllocationSummary({
          paymentAmount: '500.00',
          allocations: [
            { targetId: 'inv-1', amount: '0.00', targetOutstanding: '500.00' },
          ],
        }),
      ).toThrow(BadRequestException);
    });

    it('throws BadRequestException when allocation exceeds document outstanding balance', () => {
      expect(() =>
        computePaymentAllocationSummary({
          paymentAmount: '1000.00',
          allocations: [
            {
              targetId: 'inv-1',
              amount: '600.01',
              targetOutstanding: '600.00',
            },
          ],
        }),
      ).toThrow(BadRequestException);
    });

    it('throws BadRequestException on duplicate target IDs', () => {
      expect(() =>
        computePaymentAllocationSummary({
          paymentAmount: '1000.00',
          allocations: [
            {
              targetId: 'inv-1',
              amount: '200.00',
              targetOutstanding: '500.00',
            },
            {
              targetId: 'inv-1',
              amount: '100.00',
              targetOutstanding: '500.00',
            },
          ],
        }),
      ).toThrow(BadRequestException);
    });

    it('throws BadRequestException when sum of allocations exceeds paymentAmount', () => {
      expect(() =>
        computePaymentAllocationSummary({
          paymentAmount: '500.00',
          allocations: [
            {
              targetId: 'inv-1',
              amount: '300.00',
              targetOutstanding: '500.00',
            },
            {
              targetId: 'inv-2',
              amount: '250.00',
              targetOutstanding: '500.00',
            },
          ],
        }),
      ).toThrow(BadRequestException);
    });
  });

  describe('computeDocumentStatusAfterPayment', () => {
    it('returns PAID when newPaidAmount >= totalAmount', () => {
      expect(computeDocumentStatusAfterPayment('1000.00', '1000.00')).toBe(
        'PAID',
      );
      expect(computeDocumentStatusAfterPayment('1000.00', '1000.50')).toBe(
        'PAID',
      );
    });

    it('returns UNPAID when newPaidAmount <= 0', () => {
      expect(computeDocumentStatusAfterPayment('1000.00', '0.00')).toBe(
        'UNPAID',
      );
      expect(computeDocumentStatusAfterPayment('1000.00', '-5.00')).toBe(
        'UNPAID',
      );
    });

    it('returns PARTIAL when 0 < newPaidAmount < totalAmount', () => {
      expect(computeDocumentStatusAfterPayment('1000.00', '0.01')).toBe(
        'PARTIAL',
      );
      expect(computeDocumentStatusAfterPayment('1000.00', '999.99')).toBe(
        'PARTIAL',
      );
    });
  });

  describe('getIndianFiscalYear', () => {
    it('returns April-March Indian fiscal year string', () => {
      expect(getIndianFiscalYear(new Date('2026-04-01T00:00:00.000Z'))).toBe(
        '2026-27',
      );
      expect(getIndianFiscalYear(new Date('2027-03-31T23:59:59.000Z'))).toBe(
        '2026-27',
      );
    });
  });
});

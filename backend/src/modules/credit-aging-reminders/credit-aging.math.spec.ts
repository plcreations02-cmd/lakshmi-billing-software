import { Prisma } from '@prisma/client';
import {
  classifyAgingBucket,
  computeCreditStatus,
  formatMoney,
  getIstDateKey,
  getIstDayDiff,
  getIstEndOfDay,
  getIstStartOfDay,
  roundMoney,
} from './credit-aging.math';

describe('credit-aging.math', () => {
  describe('roundMoney & formatMoney', () => {
    it('rounds Prisma.Decimal half-up to 2 decimal places', () => {
      expect(roundMoney(new Prisma.Decimal('123.455')).toFixed(2)).toBe(
        '123.46',
      );
      expect(roundMoney(new Prisma.Decimal('123.454')).toFixed(2)).toBe(
        '123.45',
      );
      expect(formatMoney('99.9')).toBe('99.90');
      expect(formatMoney(0)).toBe('0.00');
    });
  });

  describe('IST (+05:30) date boundary helpers', () => {
    it('resolves IST calendar dates across UTC midnight boundaries', () => {
      // 2026-12-10T18:30:00.000Z === 2026-12-11 00:00:00.000 IST
      const istMidnight = new Date('2026-12-10T18:30:00.000Z');
      expect(getIstDateKey(istMidnight)).toBe('2026-12-11');

      // 2026-12-10T18:29:59.999Z === 2026-12-10 23:59:59.999 IST
      const justBeforeIstMidnight = new Date('2026-12-10T18:29:59.999Z');
      expect(getIstDateKey(justBeforeIstMidnight)).toBe('2026-12-10');
    });

    it('computes exact IST start and end of day in UTC', () => {
      const start = getIstStartOfDay('2026-12-11');
      const end = getIstEndOfDay('2026-12-11');

      expect(start.toISOString()).toBe('2026-12-10T18:30:00.000Z');
      expect(end.toISOString()).toBe('2026-12-11T18:29:59.999Z');
    });

    it('computes IST calendar day differences accurately', () => {
      const d1 = new Date('2026-12-01T18:29:59.999Z'); // Dec 1 IST
      const d2 = new Date('2026-12-01T18:30:00.000Z'); // Dec 2 IST
      expect(getIstDayDiff(d1, d2)).toBe(1);
      expect(getIstDayDiff(d2, d1)).toBe(-1);
    });
  });

  describe('classifyAgingBucket', () => {
    const asOf = getIstEndOfDay('2026-12-18');

    it('classifies future and same-day due dates as CURRENT', () => {
      expect(classifyAgingBucket(getIstStartOfDay('2026-12-25'), asOf)).toBe(
        'CURRENT',
      );
      expect(classifyAgingBucket(getIstStartOfDay('2026-12-18'), asOf)).toBe(
        'CURRENT',
      );
    });

    it('classifies 1..30 days overdue as DAYS_1_30', () => {
      expect(classifyAgingBucket(getIstStartOfDay('2026-12-17'), asOf)).toBe(
        'DAYS_1_30',
      );
      expect(classifyAgingBucket(getIstStartOfDay('2026-11-18'), asOf)).toBe(
        'DAYS_1_30',
      );
    });

    it('classifies 31..60 days overdue as DAYS_31_60', () => {
      expect(classifyAgingBucket(getIstStartOfDay('2026-11-17'), asOf)).toBe(
        'DAYS_31_60',
      );
      expect(classifyAgingBucket(getIstStartOfDay('2026-10-19'), asOf)).toBe(
        'DAYS_31_60',
      );
    });

    it('classifies 61..90 days overdue as DAYS_61_90', () => {
      expect(classifyAgingBucket(getIstStartOfDay('2026-10-18'), asOf)).toBe(
        'DAYS_61_90',
      );
      expect(classifyAgingBucket(getIstStartOfDay('2026-09-19'), asOf)).toBe(
        'DAYS_61_90',
      );
    });

    it('classifies > 90 days overdue as DAYS_OVER_90', () => {
      expect(classifyAgingBucket(getIstStartOfDay('2026-09-18'), asOf)).toBe(
        'DAYS_OVER_90',
      );
    });
  });

  describe('computeCreditStatus', () => {
    const threshold = new Prisma.Decimal('80.00');

    it('returns UNLIMITED when isUnlimited is true or limit is null', () => {
      const res1 = computeCreditStatus(
        new Prisma.Decimal('5000.00'),
        new Prisma.Decimal('1000.00'),
        true,
        threshold,
      );
      expect(res1).toEqual({
        status: 'UNLIMITED',
        availableCredit: null,
        utilizationPercent: null,
      });

      const res2 = computeCreditStatus(
        new Prisma.Decimal('5000.00'),
        null,
        false,
        threshold,
      );
      expect(res2).toEqual({
        status: 'UNLIMITED',
        availableCredit: null,
        utilizationPercent: null,
      });
    });

    it('returns OK when utilization is below warning threshold', () => {
      const res = computeCreditStatus(
        new Prisma.Decimal('5000.00'),
        new Prisma.Decimal('10000.00'),
        false,
        threshold,
      );
      expect(res.status).toBe('OK');
      expect(res.availableCredit?.toFixed(2)).toBe('5000.00');
      expect(res.utilizationPercent?.toFixed(2)).toBe('50.00');
    });

    it('returns WARNING when utilization reaches or exceeds warning threshold up to limit', () => {
      const res = computeCreditStatus(
        new Prisma.Decimal('8000.00'),
        new Prisma.Decimal('10000.00'),
        false,
        threshold,
      );
      expect(res.status).toBe('WARNING');
      expect(res.availableCredit?.toFixed(2)).toBe('2000.00');
      expect(res.utilizationPercent?.toFixed(2)).toBe('80.00');
    });

    it('returns EXCEEDED when exposure is strictly greater than limit', () => {
      const res = computeCreditStatus(
        new Prisma.Decimal('12500.50'),
        new Prisma.Decimal('10000.00'),
        false,
        threshold,
      );
      expect(res.status).toBe('EXCEEDED');
      expect(res.availableCredit?.toFixed(2)).toBe('0.00');
      expect(res.utilizationPercent?.toFixed(2)).toBe('125.01');
    });

    it('handles zero credit limit with positive exposure', () => {
      const res = computeCreditStatus(
        new Prisma.Decimal('100.00'),
        new Prisma.Decimal('0.00'),
        false,
        threshold,
      );
      expect(res.status).toBe('EXCEEDED');
      expect(res.availableCredit?.toFixed(2)).toBe('0.00');
      expect(res.utilizationPercent?.toFixed(2)).toBe('100.00');
    });
  });
});

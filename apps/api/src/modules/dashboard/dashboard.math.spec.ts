import { Prisma } from '@prisma/client';
import {
  computeChangePercent,
  computeTrend,
  getRangeWindow,
  toMoneyString,
  toNumber,
} from './dashboard.math';

describe('dashboard.math', () => {
  describe('toNumber', () => {
    it('handles null, undefined, numbers, strings, and Prisma.Decimal', () => {
      expect(toNumber(null)).toBe(0);
      expect(toNumber(undefined)).toBe(0);
      expect(toNumber(42.5)).toBe(42.5);
      expect(toNumber('1234.56')).toBe(1234.56);
      expect(toNumber('invalid')).toBe(0);
      expect(toNumber(new Prisma.Decimal('9876.54'))).toBe(9876.54);
    });
  });

  describe('toMoneyString', () => {
    it('formats values to fixed 2-decimal strings', () => {
      expect(toMoneyString(null)).toBe('0.00');
      expect(toMoneyString(undefined)).toBe('0.00');
      expect(toMoneyString(0)).toBe('0.00');
      expect(toMoneyString(-0.001)).toBe('0.00');
      expect(toMoneyString(48650)).toBe('48650.00');
      expect(toMoneyString('125.5')).toBe('125.50');
      expect(toMoneyString(new Prisma.Decimal('199.995'))).toBe('200.00');
    });
  });

  describe('computeChangePercent & computeTrend', () => {
    it('returns null and flat when previous is 0', () => {
      expect(computeChangePercent(100, 0)).toBeNull();
      expect(computeChangePercent(0, 0)).toBeNull();
      expect(computeTrend(null)).toBe('flat');
    });

    it('computes positive, negative, and zero changes accurately', () => {
      const up = computeChangePercent(150, 100);
      expect(up).toBe(50);
      expect(computeTrend(up)).toBe('up');

      const down = computeChangePercent(75, 100);
      expect(down).toBe(-25);
      expect(computeTrend(down)).toBe('down');

      const flat = computeChangePercent(100, 100);
      expect(flat).toBe(0);
      expect(computeTrend(flat)).toBe('flat');
    });
  });

  describe('getRangeWindow', () => {
    const fixedNow = new Date('2026-06-15T14:30:00.000Z');

    it('builds 7d window with 7 daily buckets', () => {
      const w = getRangeWindow('7d', fixedNow);
      expect(w.buckets).toHaveLength(7);
      expect(w.buckets[0].key).toBe('2026-06-09');
      expect(w.buckets[6].key).toBe('2026-06-15');
      expect(w.currentStart.toISOString()).toBe('2026-06-09T00:00:00.000Z');
      expect(w.currentEnd.toISOString()).toBe('2026-06-15T23:59:59.999Z');
      expect(w.previousStart.toISOString()).toBe('2026-06-02T00:00:00.000Z');
      expect(w.previousEnd.toISOString()).toBe('2026-06-08T23:59:59.999Z');
    });

    it('builds 30d window with 30 daily buckets', () => {
      const w = getRangeWindow('30d', fixedNow);
      expect(w.buckets).toHaveLength(30);
      expect(w.buckets[0].key).toBe('2026-05-17');
      expect(w.buckets[29].key).toBe('2026-06-15');
    });

    it('builds month window with full month daily buckets', () => {
      const w = getRangeWindow('month', fixedNow);
      expect(w.buckets).toHaveLength(30); // June has 30 days
      expect(w.buckets[0].key).toBe('2026-06-01');
      expect(w.buckets[29].key).toBe('2026-06-30');
      expect(w.previousStart.toISOString()).toBe('2026-05-01T00:00:00.000Z');
      expect(w.previousEnd.toISOString()).toBe('2026-05-31T23:59:59.999Z');
    });

    it('builds year window with 12 monthly buckets', () => {
      const w = getRangeWindow('year', fixedNow);
      expect(w.buckets).toHaveLength(12);
      expect(w.buckets[0].key).toBe('2026-01');
      expect(w.buckets[0].label).toBe('Jan');
      expect(w.buckets[11].key).toBe('2026-12');
      expect(w.buckets[11].label).toBe('Dec');
      expect(w.previousStart.toISOString()).toBe('2025-01-01T00:00:00.000Z');
      expect(w.previousEnd.toISOString()).toBe('2025-12-31T23:59:59.999Z');
    });
  });
});

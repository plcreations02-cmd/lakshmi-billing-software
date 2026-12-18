import { AccountCategory, NormalBalance, Prisma } from '@prisma/client';
import {
  computeSignedAccountBalance,
  formatMoney,
  getDefaultNormalBalanceForCategory,
  getIndianFinancialYearRange,
  roundMoney,
  validateBalancedJournalLines,
} from './accounting.math';

describe('accounting.math', () => {
  describe('roundMoney & formatMoney', () => {
    it('rounds half-up to 2 decimal places', () => {
      expect(roundMoney('10.125').toString()).toBe('10.13');
      expect(roundMoney('10.124').toString()).toBe('10.12');
      expect(formatMoney(100)).toBe('100.00');
      expect(formatMoney(new Prisma.Decimal('42.5'))).toBe('42.50');
    });
  });

  describe('computeSignedAccountBalance & getDefaultNormalBalanceForCategory', () => {
    it('computes signed balances for DEBIT normal accounts (ASSET, EXPENSE, CONTRA-INCOME)', () => {
      expect(
        computeSignedAccountBalance(
          AccountCategory.ASSET,
          NormalBalance.DEBIT,
          '1500.00',
          '500.00',
        ).toFixed(2),
      ).toBe('1000.00');

      expect(
        computeSignedAccountBalance(
          AccountCategory.INCOME,
          NormalBalance.DEBIT,
          '250.00',
          '50.00',
        ).toFixed(2),
      ).toBe('200.00');
    });

    it('computes signed balances for CREDIT normal accounts (LIABILITY, EQUITY, INCOME)', () => {
      expect(
        computeSignedAccountBalance(
          AccountCategory.LIABILITY,
          NormalBalance.CREDIT,
          '200.00',
          '1200.00',
        ).toFixed(2),
      ).toBe('1000.00');

      expect(
        computeSignedAccountBalance(
          AccountCategory.INCOME,
          NormalBalance.CREDIT,
          '0.00',
          '5000.00',
        ).toFixed(2),
      ).toBe('5000.00');
    });

    it('returns standard default normal balances per category', () => {
      expect(getDefaultNormalBalanceForCategory(AccountCategory.ASSET)).toBe(
        NormalBalance.DEBIT,
      );
      expect(getDefaultNormalBalanceForCategory(AccountCategory.EXPENSE)).toBe(
        NormalBalance.DEBIT,
      );
      expect(
        getDefaultNormalBalanceForCategory(AccountCategory.LIABILITY),
      ).toBe(NormalBalance.CREDIT);
      expect(getDefaultNormalBalanceForCategory(AccountCategory.EQUITY)).toBe(
        NormalBalance.CREDIT,
      );
      expect(getDefaultNormalBalanceForCategory(AccountCategory.INCOME)).toBe(
        NormalBalance.CREDIT,
      );
    });
  });

  describe('getIndianFinancialYearRange', () => {
    it('parses Indian FY label 2025-26 to Apr 1 2025 .. Mar 31 2026 IST', () => {
      const range = getIndianFinancialYearRange('2025-26');
      expect(range.fiscalYear).toBe('2025-26');
      expect(range.startYear).toBe(2025);
      expect(range.endYear).toBe(2026);
      expect(range.startDate.toISOString()).toBe('2025-03-31T18:30:00.000Z');
      expect(range.endDate.toISOString()).toBe('2026-03-31T18:29:59.999Z');
    });

    it('handles IST boundary on March 31 vs April 1', () => {
      // 2026-03-31T18:00:00Z is 2026-03-31 23:30:00 IST -> still FY 2025-26
      const march31Ist = new Date('2026-03-31T18:00:00.000Z');
      expect(getIndianFinancialYearRange(march31Ist).fiscalYear).toBe(
        '2025-26',
      );

      // 2026-03-31T18:30:00Z is 2026-04-01 00:00:00 IST -> FY 2026-27
      const april1Ist = new Date('2026-03-31T18:30:00.000Z');
      expect(getIndianFinancialYearRange(april1Ist).fiscalYear).toBe('2026-27');
    });

    it('rejects invalid FY labels', () => {
      expect(() => getIndianFinancialYearRange('2025-28')).toThrow();
      expect(() => getIndianFinancialYearRange('not-a-date')).toThrow();
    });
  });

  describe('validateBalancedJournalLines', () => {
    it('validates balanced multi-line journal entries with Decimal precision', () => {
      const result = validateBalancedJournalLines([
        { accountId: 'acc1', debit: '118.00', credit: '0.00' },
        { accountId: 'acc2', debit: '0.00', credit: '100.00' },
        { accountId: 'acc3', debit: '0.00', credit: '9.00' },
        { accountId: 'acc4', debit: '0.00', credit: '9.00' },
      ]);

      expect(result.totalDebit.toFixed(2)).toBe('118.00');
      expect(result.totalCredit.toFixed(2)).toBe('118.00');
      expect(result.lines).toHaveLength(4);
    });

    it('rejects unbalanced, single-line, zero, or dual-sided lines', () => {
      expect(() =>
        validateBalancedJournalLines([
          { accountId: 'acc1', debit: '100.00', credit: '0.00' },
        ]),
      ).toThrow();

      expect(() =>
        validateBalancedJournalLines([
          { accountId: 'acc1', debit: '100.00', credit: '0.00' },
          { accountId: 'acc2', debit: '0.00', credit: '99.99' },
        ]),
      ).toThrow();

      expect(() =>
        validateBalancedJournalLines([
          { accountId: 'acc1', debit: '10.00', credit: '10.00' },
          { accountId: 'acc2', debit: '0.00', credit: '0.00' },
        ]),
      ).toThrow();
    });
  });
});

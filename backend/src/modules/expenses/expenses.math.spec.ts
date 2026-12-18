import { Prisma } from '@prisma/client';
import {
  computeExpenseSummary,
  DEFAULT_EXPENSE_CATEGORIES,
  getIndianFiscalYear,
} from './expenses.math';

describe('expenses.math', () => {
  it('exposes the expected default expense categories', () => {
    expect(DEFAULT_EXPENSE_CATEGORIES).toEqual([
      'Rent',
      'Electricity',
      'Internet',
      'Salary',
      'Transport',
      'Packaging',
      'Maintenance',
      'Marketing',
      'Office Supplies',
      'Travel',
      'Miscellaneous',
    ]);
  });

  it('computes Indian fiscal year accurately across April boundary', () => {
    expect(getIndianFiscalYear(new Date('2026-03-31T23:59:59.000Z'))).toBe(
      '2025-26',
    );
    expect(getIndianFiscalYear(new Date('2026-04-01T00:00:00.000Z'))).toBe(
      '2026-27',
    );
  });

  it('returns zeroed summary for empty expenses list', () => {
    const summary = computeExpenseSummary(
      [],
      new Date('2026-05-15T00:00:00.000Z'),
    );

    expect(summary).toEqual({
      totalExpenses: '0.00',
      pettyCashTotal: '0.00',
      regularExpensesTotal: '0.00',
      currentMonthTotal: '0.00',
      currentYearTotal: '0.00',
      expenseCount: 0,
      categoryBreakdown: [],
      monthlyBreakdown: [],
    });
  });

  it('computes totals, petty cash split, category breakdown, and monthly breakdown with Decimal precision', () => {
    const now = new Date('2026-05-20T12:00:00.000Z');
    const summary = computeExpenseSummary(
      [
        {
          amount: new Prisma.Decimal('1000.10'),
          category: 'Rent',
          isPettyCash: false,
          incurredAt: new Date('2026-05-02T10:00:00.000Z'),
        },
        {
          amount: '250.25',
          category: 'Office Supplies',
          isPettyCash: true,
          incurredAt: new Date('2026-05-10T10:00:00.000Z'),
        },
        {
          amount: '499.65',
          category: 'Electricity',
          isPettyCash: false,
          incurredAt: new Date('2026-04-18T10:00:00.000Z'),
        },
        {
          amount: '250.00',
          category: 'Office Supplies',
          isPettyCash: true,
          incurredAt: new Date('2025-12-15T10:00:00.000Z'),
        },
      ],
      now,
    );

    expect(summary.totalExpenses).toBe('2000.00');
    expect(summary.pettyCashTotal).toBe('500.25');
    expect(summary.regularExpensesTotal).toBe('1499.75');
    expect(summary.currentMonthTotal).toBe('1250.35');
    expect(summary.currentYearTotal).toBe('1750.00');
    expect(summary.expenseCount).toBe(4);

    expect(summary.categoryBreakdown).toEqual([
      { category: 'Rent', amount: '1000.10', count: 1, percentage: 50 },
      {
        category: 'Office Supplies',
        amount: '500.25',
        count: 2,
        percentage: 25,
      },
      { category: 'Electricity', amount: '499.65', count: 1, percentage: 25 },
    ]);

    expect(summary.monthlyBreakdown).toEqual([
      {
        month: '2025-12',
        amount: '250.00',
        pettyCashAmount: '250.00',
        regularAmount: '0.00',
        count: 1,
      },
      {
        month: '2026-04',
        amount: '499.65',
        pettyCashAmount: '0.00',
        regularAmount: '499.65',
        count: 1,
      },
      {
        month: '2026-05',
        amount: '1250.35',
        pettyCashAmount: '250.25',
        regularAmount: '1000.10',
        count: 2,
      },
    ]);
  });
});

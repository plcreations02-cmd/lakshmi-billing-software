import { Prisma } from '@prisma/client';

export const DEFAULT_EXPENSE_CATEGORIES = [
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
] as const;

export type DefaultExpenseCategory = (typeof DEFAULT_EXPENSE_CATEGORIES)[number];

export type DecimalInput = Prisma.Decimal | string | number;

export interface ExpenseSummaryRecordInput {
  amount: DecimalInput;
  category: string;
  isPettyCash: boolean;
  incurredAt: Date | string;
}

export interface ExpenseCategoryBreakdownItem {
  category: string;
  amount: string;
  count: number;
  percentage: number;
}

export interface ExpenseMonthlyBreakdownItem {
  month: string;
  amount: string;
  pettyCashAmount: string;
  regularAmount: string;
  count: number;
}

export interface ComputedExpenseSummary {
  totalExpenses: string;
  pettyCashTotal: string;
  regularExpensesTotal: string;
  currentMonthTotal: string;
  currentYearTotal: string;
  expenseCount: number;
  categoryBreakdown: ExpenseCategoryBreakdownItem[];
  monthlyBreakdown: ExpenseMonthlyBreakdownItem[];
}

const ZERO = new Prisma.Decimal(0);
const HUNDRED = new Prisma.Decimal(100);

function toDecimal(value: DecimalInput): Prisma.Decimal {
  return value instanceof Prisma.Decimal ? value : new Prisma.Decimal(value);
}

function roundMoney(value: Prisma.Decimal): Prisma.Decimal {
  return value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

function formatMoney(value: Prisma.Decimal): string {
  return roundMoney(value).toFixed(2);
}

export function getIndianFiscalYear(date: Date = new Date()): string {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth(); // 0 = Jan, 3 = Apr
  const startYear = month >= 3 ? year : year - 1;
  const endYearShort = String((startYear + 1) % 100).padStart(2, '0');
  return `${startYear}-${endYearShort}`;
}

export function computeExpenseSummary(
  expenses: ExpenseSummaryRecordInput[],
  now: Date = new Date(),
): ComputedExpenseSummary {
  const currentYear = now.getUTCFullYear();
  const currentMonth = now.getUTCMonth();

  let totalExpenses = ZERO;
  let pettyCashTotal = ZERO;
  let regularExpensesTotal = ZERO;
  let currentMonthTotal = ZERO;
  let currentYearTotal = ZERO;

  const categoryMap = new Map<
    string,
    { amount: Prisma.Decimal; count: number }
  >();
  const monthlyMap = new Map<
    string,
    {
      amount: Prisma.Decimal;
      pettyCashAmount: Prisma.Decimal;
      regularAmount: Prisma.Decimal;
      count: number;
    }
  >();

  for (const expense of expenses) {
    const amount = roundMoney(toDecimal(expense.amount));
    const incurredAt =
      expense.incurredAt instanceof Date
        ? expense.incurredAt
        : new Date(expense.incurredAt);

    totalExpenses = roundMoney(totalExpenses.add(amount));

    if (expense.isPettyCash) {
      pettyCashTotal = roundMoney(pettyCashTotal.add(amount));
    } else {
      regularExpensesTotal = roundMoney(regularExpensesTotal.add(amount));
    }

    const expYear = incurredAt.getUTCFullYear();
    const expMonth = incurredAt.getUTCMonth();

    if (expYear === currentYear) {
      currentYearTotal = roundMoney(currentYearTotal.add(amount));
      if (expMonth === currentMonth) {
        currentMonthTotal = roundMoney(currentMonthTotal.add(amount));
      }
    }

    const categoryKey = expense.category.trim() || 'Miscellaneous';
    const existingCat = categoryMap.get(categoryKey) ?? {
      amount: ZERO,
      count: 0,
    };
    existingCat.amount = roundMoney(existingCat.amount.add(amount));
    existingCat.count += 1;
    categoryMap.set(categoryKey, existingCat);

    const monthKey = `${expYear}-${String(expMonth + 1).padStart(2, '0')}`;
    const existingMonth = monthlyMap.get(monthKey) ?? {
      amount: ZERO,
      pettyCashAmount: ZERO,
      regularAmount: ZERO,
      count: 0,
    };
    existingMonth.amount = roundMoney(existingMonth.amount.add(amount));
    if (expense.isPettyCash) {
      existingMonth.pettyCashAmount = roundMoney(
        existingMonth.pettyCashAmount.add(amount),
      );
    } else {
      existingMonth.regularAmount = roundMoney(
        existingMonth.regularAmount.add(amount),
      );
    }
    existingMonth.count += 1;
    monthlyMap.set(monthKey, existingMonth);
  }

  const categoryBreakdown: ExpenseCategoryBreakdownItem[] = Array.from(
    categoryMap.entries(),
  )
    .sort((a, b) => {
      const cmp = b[1].amount.comparedTo(a[1].amount);
      return cmp !== 0 ? cmp : a[0].localeCompare(b[0]);
    })
    .map(([category, stats]) => ({
      category,
      amount: formatMoney(stats.amount),
      count: stats.count,
      percentage: totalExpenses.gt(ZERO)
        ? stats.amount
            .div(totalExpenses)
            .mul(HUNDRED)
            .toDecimalPlaces(1, Prisma.Decimal.ROUND_HALF_UP)
            .toNumber()
        : 0,
    }));

  const monthlyBreakdown: ExpenseMonthlyBreakdownItem[] = Array.from(
    monthlyMap.entries(),
  )
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([month, stats]) => ({
      month,
      amount: formatMoney(stats.amount),
      pettyCashAmount: formatMoney(stats.pettyCashAmount),
      regularAmount: formatMoney(stats.regularAmount),
      count: stats.count,
    }));

  return {
    totalExpenses: formatMoney(totalExpenses),
    pettyCashTotal: formatMoney(pettyCashTotal),
    regularExpensesTotal: formatMoney(regularExpensesTotal),
    currentMonthTotal: formatMoney(currentMonthTotal),
    currentYearTotal: formatMoney(currentYearTotal),
    expenseCount: expenses.length,
    categoryBreakdown,
    monthlyBreakdown,
  };
}

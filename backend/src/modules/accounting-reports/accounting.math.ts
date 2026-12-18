import { BadRequestException } from '@nestjs/common';
import { AccountCategory, NormalBalance, Prisma } from '@prisma/client';

export const ZERO = new Prisma.Decimal(0);
const IST_OFFSET_MS = 330 * 60 * 1000; // UTC+05:30

export function roundMoney(value: Prisma.Decimal.Value): Prisma.Decimal {
  return new Prisma.Decimal(value).toDecimalPlaces(
    2,
    Prisma.Decimal.ROUND_HALF_UP,
  );
}

export function formatMoney(value: Prisma.Decimal.Value): string {
  return roundMoney(value).toFixed(2);
}

export function getDefaultNormalBalanceForCategory(
  category: AccountCategory,
): NormalBalance {
  switch (category) {
    case AccountCategory.ASSET:
    case AccountCategory.EXPENSE:
      return NormalBalance.DEBIT;
    case AccountCategory.LIABILITY:
    case AccountCategory.EQUITY:
    case AccountCategory.INCOME:
      return NormalBalance.CREDIT;
  }
}

export function computeSignedAccountBalance(
  _category: AccountCategory,
  normalBalance: NormalBalance,
  debit: Prisma.Decimal.Value,
  credit: Prisma.Decimal.Value,
): Prisma.Decimal {
  const debitDec = roundMoney(debit);
  const creditDec = roundMoney(credit);
  if (normalBalance === NormalBalance.DEBIT) {
    return roundMoney(debitDec.sub(creditDec));
  }
  return roundMoney(creditDec.sub(debitDec));
}

export interface IndianFinancialYearRange {
  fiscalYear: string;
  startYear: number;
  endYear: number;
  startDate: Date;
  endDate: Date;
}

export function getIndianFinancialYearRange(
  fyLabelOrDate?: string | Date,
): IndianFinancialYearRange {
  let startYear: number;

  if (typeof fyLabelOrDate === 'string') {
    const trimmed = fyLabelOrDate.trim();
    const fyMatch = /^(?:FY)?(\d{4})-(\d{2,4})$/i.exec(trimmed);
    if (fyMatch) {
      startYear = Number.parseInt(fyMatch[1], 10);
      const suffix = Number.parseInt(fyMatch[2], 10);
      const expectedTwoDigit = (startYear + 1) % 100;
      const expectedFourDigit = startYear + 1;
      if (
        (fyMatch[2].length === 2 && suffix !== expectedTwoDigit) ||
        (fyMatch[2].length === 4 && suffix !== expectedFourDigit) ||
        (fyMatch[2].length !== 2 && fyMatch[2].length !== 4)
      ) {
        throw new BadRequestException(
          `Invalid Indian financial year label: "${fyLabelOrDate}"`,
        );
      }
    } else {
      const parsed = new Date(trimmed);
      if (Number.isNaN(parsed.getTime())) {
        throw new BadRequestException(
          `Invalid financial year or date: "${fyLabelOrDate}"`,
        );
      }
      startYear = getIstFiscalStartYear(parsed);
    }
  } else {
    const date = fyLabelOrDate ?? new Date();
    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException('Invalid date for financial year');
    }
    startYear = getIstFiscalStartYear(date);
  }

  const endYear = startYear + 1;
  const fiscalYear = `${startYear}-${String(endYear).slice(-2)}`;
  const startDate = new Date(`${startYear}-04-01T00:00:00.000+05:30`);
  const endDate = new Date(`${endYear}-03-31T23:59:59.999+05:30`);

  return {
    fiscalYear,
    startYear,
    endYear,
    startDate,
    endDate,
  };
}

function getIstFiscalStartYear(date: Date): number {
  const istDate = new Date(date.getTime() + IST_OFFSET_MS);
  const istYear = istDate.getUTCFullYear();
  const istMonth = istDate.getUTCMonth(); // 0 = Jan, 3 = Apr
  return istMonth >= 3 ? istYear : istYear - 1;
}

export function getIndianFiscalYear(date: Date = new Date()): string {
  return getIndianFinancialYearRange(date).fiscalYear;
}

export interface JournalLineInput {
  accountId: string;
  debit: Prisma.Decimal.Value;
  credit: Prisma.Decimal.Value;
  description?: string | null;
}

export interface NormalizedJournalLine {
  accountId: string;
  debit: Prisma.Decimal;
  credit: Prisma.Decimal;
  description: string | null;
}

export interface ValidatedJournalLinesResult {
  totalDebit: Prisma.Decimal;
  totalCredit: Prisma.Decimal;
  lines: NormalizedJournalLine[];
}

export function validateBalancedJournalLines(
  lines: JournalLineInput[],
): ValidatedJournalLinesResult {
  if (!Array.isArray(lines) || lines.length < 2) {
    throw new BadRequestException(
      'Journal entry must have at least 2 lines',
    );
  }

  let totalDebit = ZERO;
  let totalCredit = ZERO;
  const normalizedLines: NormalizedJournalLine[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const debit = roundMoney(line.debit ?? 0);
    const credit = roundMoney(line.credit ?? 0);

    if (debit.lt(ZERO) || credit.lt(ZERO)) {
      throw new BadRequestException(
        `Journal line ${i + 1} cannot have negative debit or credit`,
      );
    }

    if (debit.gt(ZERO) && credit.gt(ZERO)) {
      throw new BadRequestException(
        `Journal line ${i + 1} cannot have both debit and credit greater than zero`,
      );
    }

    if (debit.eq(ZERO) && credit.eq(ZERO)) {
      throw new BadRequestException(
        `Journal line ${i + 1} must have either a debit or credit greater than zero`,
      );
    }

    totalDebit = roundMoney(totalDebit.add(debit));
    totalCredit = roundMoney(totalCredit.add(credit));
    normalizedLines.push({
      accountId: line.accountId,
      debit,
      credit,
      description: line.description?.trim() ? line.description.trim() : null,
    });
  }

  if (totalDebit.lte(ZERO) || totalCredit.lte(ZERO)) {
    throw new BadRequestException(
      'Journal entry total debit and credit must be greater than zero',
    );
  }

  if (!totalDebit.eq(totalCredit)) {
    throw new BadRequestException(
      `Journal entry is unbalanced: totalDebit (${totalDebit.toFixed(2)}) != totalCredit (${totalCredit.toFixed(2)})`,
    );
  }

  return {
    totalDebit,
    totalCredit,
    lines: normalizedLines,
  };
}

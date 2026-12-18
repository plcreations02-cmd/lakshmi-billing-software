import { Prisma } from '@prisma/client';

export type DecimalInput = Prisma.Decimal | string | number;

export type AgingBucket =
  | 'CURRENT'
  | 'DAYS_1_30'
  | 'DAYS_31_60'
  | 'DAYS_61_90'
  | 'DAYS_OVER_90';

export type CreditStatusValue = 'OK' | 'WARNING' | 'EXCEEDED' | 'UNLIMITED';

export interface CreditStatusResult {
  status: CreditStatusValue;
  availableCredit: Prisma.Decimal | null;
  utilizationPercent: Prisma.Decimal | null;
}

export const ZERO = new Prisma.Decimal(0);
export const HUNDRED = new Prisma.Decimal(100);

const IST_OFFSET_MS = 330 * 60 * 1000;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function toDecimal(value: DecimalInput | null | undefined): Prisma.Decimal {
  if (value === null || value === undefined) {
    return ZERO;
  }
  return value instanceof Prisma.Decimal ? value : new Prisma.Decimal(value);
}

export function roundMoney(value: DecimalInput): Prisma.Decimal {
  return toDecimal(value).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

export function formatMoney(value: DecimalInput): string {
  return roundMoney(value).toFixed(2);
}

export function toIstParts(date: Date): {
  year: number;
  month: number;
  day: number;
} {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  return {
    year: ist.getUTCFullYear(),
    month: ist.getUTCMonth() + 1,
    day: ist.getUTCDate(),
  };
}

export function getIstDateKey(date: Date): string {
  const { year, month, day } = toIstParts(date);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function parseDateInputToIstParts(input: Date | string): {
  year: number;
  month: number;
  day: number;
} {
  if (typeof input === 'string') {
    const trimmed = input.trim();
    const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    if (dateOnlyMatch) {
      return {
        year: Number(dateOnlyMatch[1]),
        month: Number(dateOnlyMatch[2]),
        day: Number(dateOnlyMatch[3]),
      };
    }
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) {
      throw new Error(`Invalid date input: ${input}`);
    }
    return toIstParts(parsed);
  }
  return toIstParts(input);
}

export function getIstStartOfDay(input: Date | string): Date {
  const { year, month, day } = parseDateInputToIstParts(input);
  return new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0) - IST_OFFSET_MS);
}

export function getIstEndOfDay(input: Date | string): Date {
  const { year, month, day } = parseDateInputToIstParts(input);
  return new Date(
    Date.UTC(year, month - 1, day, 23, 59, 59, 999) - IST_OFFSET_MS,
  );
}

export function getIstDayDiff(fromDate: Date, toDate: Date): number {
  const fromStart = getIstStartOfDay(fromDate).getTime();
  const toStart = getIstStartOfDay(toDate).getTime();
  return Math.round((toStart - fromStart) / MS_PER_DAY);
}

export function classifyAgingBucket(dueDate: Date, asOfDate: Date): AgingBucket {
  const daysPastDue = getIstDayDiff(dueDate, asOfDate);

  if (daysPastDue <= 0) {
    return 'CURRENT';
  }
  if (daysPastDue <= 30) {
    return 'DAYS_1_30';
  }
  if (daysPastDue <= 60) {
    return 'DAYS_31_60';
  }
  if (daysPastDue <= 90) {
    return 'DAYS_61_90';
  }
  return 'DAYS_OVER_90';
}

export function computeCreditStatus(
  exposure: Prisma.Decimal,
  limit: Prisma.Decimal | null,
  isUnlimited: boolean,
  warningThresholdPercent: Prisma.Decimal,
): CreditStatusResult {
  const roundedExposure = roundMoney(exposure);

  if (isUnlimited || limit === null) {
    return {
      status: 'UNLIMITED',
      availableCredit: null,
      utilizationPercent: null,
    };
  }

  const roundedLimit = roundMoney(limit);
  const availableCredit = roundMoney(
    Prisma.Decimal.max(ZERO, roundedLimit.sub(roundedExposure)),
  );
  const utilizationPercent = roundedLimit.gt(ZERO)
    ? roundMoney(roundedExposure.div(roundedLimit).mul(HUNDRED))
    : roundedExposure.gt(ZERO)
      ? new Prisma.Decimal('100.00')
      : new Prisma.Decimal('0.00');

  let status: CreditStatusValue = 'OK';
  if (roundedExposure.gt(roundedLimit)) {
    status = 'EXCEEDED';
  } else if (utilizationPercent.gte(roundMoney(warningThresholdPercent))) {
    status = 'WARNING';
  }

  return {
    status,
    availableCredit,
    utilizationPercent,
  };
}

import { DashboardRange, MoneyString } from '@pl/shared';
import { Prisma } from '@prisma/client';

export type NumericInput = Prisma.Decimal | number | string | null | undefined;

export interface TrendBucket {
  key: string;
  label: string;
  start: Date;
  end: Date;
}

export interface RangeWindow {
  currentStart: Date;
  currentEnd: Date;
  previousStart: Date;
  previousEnd: Date;
  buckets: TrendBucket[];
}

const MONTH_SHORT_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export function toNumber(value: NumericInput): number {
  if (value === null || value === undefined) {
    return 0;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (typeof value === 'string') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof value === 'object' && 'toNumber' in value && typeof value.toNumber === 'function') {
    const parsed = value.toNumber();
    return Number.isFinite(parsed) ? parsed : 0;
  }
  const parsed = Number(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

export function toMoneyString(value: NumericInput): MoneyString {
  const num = toNumber(value);
  const normalized = Math.abs(num) < 0.005 ? 0 : num;
  return normalized.toFixed(2);
}

export function computeChangePercent(
  current: number,
  previous: number,
): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous)) {
    return null;
  }
  if (previous === 0) {
    return null;
  }
  const pct = ((current - previous) / Math.abs(previous)) * 100;
  return Math.round(pct * 10) / 10;
}

export function computeTrend(
  changePercent: number | null,
): 'up' | 'down' | 'flat' {
  if (changePercent === null || changePercent === 0) {
    return 'flat';
  }
  return changePercent > 0 ? 'up' : 'down';
}

function formatUtcDayKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatUtcDayLabel(date: Date): string {
  const month = MONTH_SHORT_NAMES[date.getUTCMonth()];
  const day = date.getUTCDate();
  return `${month} ${day}`;
}

function buildDailyBuckets(start: Date, dayCount: number): TrendBucket[] {
  const buckets: TrendBucket[] = [];
  const startY = start.getUTCFullYear();
  const startM = start.getUTCMonth();
  const startD = start.getUTCDate();

  for (let i = 0; i < dayCount; i++) {
    const bucketStart = new Date(Date.UTC(startY, startM, startD + i, 0, 0, 0, 0));
    const bucketEnd = new Date(Date.UTC(startY, startM, startD + i, 23, 59, 59, 999));
    buckets.push({
      key: formatUtcDayKey(bucketStart),
      label: formatUtcDayLabel(bucketStart),
      start: bucketStart,
      end: bucketEnd,
    });
  }
  return buckets;
}

export function getRangeWindow(
  range: DashboardRange,
  now: Date = new Date(),
): RangeWindow {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const d = now.getUTCDate();

  if (range === '7d' || range === '30d') {
    const days = range === '7d' ? 7 : 30;
    const currentStart = new Date(Date.UTC(y, m, d - (days - 1), 0, 0, 0, 0));
    const currentEnd = new Date(Date.UTC(y, m, d, 23, 59, 59, 999));
    const previousStart = new Date(Date.UTC(y, m, d - (days * 2 - 1), 0, 0, 0, 0));
    const previousEnd = new Date(Date.UTC(y, m, d - days, 23, 59, 59, 999));

    return {
      currentStart,
      currentEnd,
      previousStart,
      previousEnd,
      buckets: buildDailyBuckets(currentStart, days),
    };
  }

  if (range === 'month') {
    const currentStart = new Date(Date.UTC(y, m, 1, 0, 0, 0, 0));
    const currentEnd = new Date(Date.UTC(y, m + 1, 0, 23, 59, 59, 999));
    const previousStart = new Date(Date.UTC(y, m - 1, 1, 0, 0, 0, 0));
    const previousEnd = new Date(Date.UTC(y, m, 0, 23, 59, 59, 999));
    const daysInMonth = currentEnd.getUTCDate();

    return {
      currentStart,
      currentEnd,
      previousStart,
      previousEnd,
      buckets: buildDailyBuckets(currentStart, daysInMonth),
    };
  }

  // 'year'
  const currentStart = new Date(Date.UTC(y, 0, 1, 0, 0, 0, 0));
  const currentEnd = new Date(Date.UTC(y, 11, 31, 23, 59, 59, 999));
  const previousStart = new Date(Date.UTC(y - 1, 0, 1, 0, 0, 0, 0));
  const previousEnd = new Date(Date.UTC(y - 1, 11, 31, 23, 59, 59, 999));

  const buckets: TrendBucket[] = [];
  for (let monthIndex = 0; monthIndex < 12; monthIndex++) {
    const bucketStart = new Date(Date.UTC(y, monthIndex, 1, 0, 0, 0, 0));
    const bucketEnd = new Date(Date.UTC(y, monthIndex + 1, 0, 23, 59, 59, 999));
    buckets.push({
      key: `${y}-${String(monthIndex + 1).padStart(2, '0')}`,
      label: MONTH_SHORT_NAMES[monthIndex],
      start: bucketStart,
      end: bucketEnd,
    });
  }

  return {
    currentStart,
    currentEnd,
    previousStart,
    previousEnd,
    buckets,
  };
}

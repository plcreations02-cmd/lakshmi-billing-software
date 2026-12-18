import { BadRequestException } from '@nestjs/common';
import {
  GstFilingFrequency,
  GstSupplyCategory,
  Prisma,
} from '@prisma/client';

export const ZERO = new Prisma.Decimal(0);
const TWO = new Prisma.Decimal(2);
const B2C_LARGE_THRESHOLD = new Prisma.Decimal(250000);
const IST_OFFSET_MS = 330 * 60 * 1000; // UTC+05:30

const GSTIN_REGEX =
  /^(0[1-9]|[12][0-9]|3[0-8]|97|99)[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export type GstTaxType = 'INTRA_STATE' | 'INTER_STATE';

export type Gstr1SupplyBucket =
  | 'B2B'
  | 'EXPORT'
  | 'NIL_EXEMPT_NON_GST'
  | 'B2C_LARGE'
  | 'B2C_OTHERS';

export type TaxPeriodType = 'MONTHLY' | 'QUARTERLY' | 'ANNUAL' | 'CUSTOM';

export interface ResolvedTaxPeriod {
  periodKey: string;
  financialYear: string;
  periodType: TaxPeriodType;
  fromDate: Date;
  toDate: Date;
}

export interface GstTaxSplit {
  cgstAmount: Prisma.Decimal;
  sgstAmount: Prisma.Decimal;
  igstAmount: Prisma.Decimal;
}

export interface Gstr1ClassifyInput {
  customerGstin?: string | null;
  isExport?: boolean;
  gstSupplyCategory?: GstSupplyCategory | string | null;
  placeOfSupplyStateCode?: string | null;
  customerStateCode?: string | null;
  totalAmount: Prisma.Decimal.Value;
}

export interface TaxBucketsInput {
  igst: Prisma.Decimal.Value;
  cgst: Prisma.Decimal.Value;
  sgst: Prisma.Decimal.Value;
  cess?: Prisma.Decimal.Value;
}

export interface TaxBucketsDecimal {
  igst: Prisma.Decimal;
  cgst: Prisma.Decimal;
  sgst: Prisma.Decimal;
  cess: Prisma.Decimal;
  total: Prisma.Decimal;
}

export interface ItcUtilisationResult {
  liability: TaxBucketsDecimal;
  availableItc: TaxBucketsDecimal;
  itcUtilised: {
    igstFromIgst: Prisma.Decimal;
    cgstFromIgst: Prisma.Decimal;
    sgstFromIgst: Prisma.Decimal;
    cgstFromCgst: Prisma.Decimal;
    igstFromCgst: Prisma.Decimal;
    sgstFromSgst: Prisma.Decimal;
    igstFromSgst: Prisma.Decimal;
    cessFromCess: Prisma.Decimal;
    byHead: TaxBucketsDecimal;
  };
  cashPayable: TaxBucketsDecimal;
  closingItcBalance: TaxBucketsDecimal;
}

export function toDecimal(value: Prisma.Decimal.Value): Prisma.Decimal {
  return value instanceof Prisma.Decimal ? value : new Prisma.Decimal(value);
}

export function roundMoney(value: Prisma.Decimal.Value): Prisma.Decimal {
  return toDecimal(value).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

export function formatMoney(value: Prisma.Decimal.Value): string {
  return roundMoney(value).toFixed(2);
}

export function normalizeGstin(gstin?: string | null): string | null {
  if (!gstin) return null;
  const trimmed = gstin.trim().toUpperCase();
  return trimmed.length > 0 ? trimmed : null;
}

export function normalizeStateCode(stateCode?: string | null): string | null {
  if (!stateCode) return null;
  const trimmed = stateCode.trim().toUpperCase();
  return trimmed.length > 0 ? trimmed : null;
}

export function isValidGstin(gstin?: string | null): boolean {
  const normalized = normalizeGstin(gstin);
  if (!normalized) return false;
  return GSTIN_REGEX.test(normalized);
}

export function extractStateCodeFromGstin(
  gstin?: string | null,
): string | null {
  const normalized = normalizeGstin(gstin);
  if (!normalized || !isValidGstin(normalized)) {
    return null;
  }
  return normalized.slice(0, 2);
}

function getIstParts(date: Date): { year: number; month: number; day: number } {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  return {
    year: ist.getUTCFullYear(),
    month: ist.getUTCMonth() + 1, // 1..12
    day: ist.getUTCDate(),
  };
}

export function getIndianFyForYearMonth(year: number, month: number): string {
  const startYear = month >= 4 ? year : year - 1;
  const endYearShort = String((startYear + 1) % 100).padStart(2, '0');
  return `${startYear}-${endYearShort}`;
}

export function getIndianFyForDate(date: Date): string {
  const { year, month } = getIstParts(date);
  return getIndianFyForYearMonth(year, month);
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function makeIstStartOfDay(year: number, month: number, day: number): Date {
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return new Date(`${year}-${mm}-${dd}T00:00:00.000+05:30`);
}

function makeIstEndOfDay(year: number, month: number, day: number): Date {
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return new Date(`${year}-${mm}-${dd}T23:59:59.999+05:30`);
}

function parseBoundaryDate(input: string, isEnd: boolean): Date {
  const trimmed = input.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return new Date(
      `${trimmed}T${isEnd ? '23:59:59.999' : '00:00:00.000'}+05:30`,
    );
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestException(`Invalid date value: "${input}"`);
  }
  return parsed;
}

export function resolveTaxPeriodRange(
  periodKey?: string | null,
  fromDateInput?: string | Date | null,
  toDateInput?: string | Date | null,
  filingFrequency: GstFilingFrequency = GstFilingFrequency.MONTHLY,
): ResolvedTaxPeriod {
  const normalizedKey = periodKey?.trim().toUpperCase();

  if (normalizedKey) {
    // 1. Monthly: YYYY-MM
    const monthlyMatch = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(normalizedKey);
    if (monthlyMatch) {
      const year = Number.parseInt(monthlyMatch[1], 10);
      const month = Number.parseInt(monthlyMatch[2], 10);
      const lastDay = daysInMonth(year, month);
      return {
        periodKey: `${year}-${String(month).padStart(2, '0')}`,
        financialYear: getIndianFyForYearMonth(year, month),
        periodType: 'MONTHLY',
        fromDate: makeIstStartOfDay(year, month, 1),
        toDate: makeIstEndOfDay(year, month, lastDay),
      };
    }

    // 2. Indian FY Quarterly: YYYY-Q1..Q4 (Q1=Apr-Jun, Q2=Jul-Sep, Q3=Oct-Dec, Q4=Jan-Mar of YYYY+1)
    const quarterMatch = /^(\d{4})-Q([1-4])$/.exec(normalizedKey);
    if (quarterMatch) {
      const fyStartYear = Number.parseInt(quarterMatch[1], 10);
      const quarter = Number.parseInt(quarterMatch[2], 10);
      const quarterStartMonths: Record<
        number,
        { startYear: number; startMonth: number; endYear: number; endMonth: number }
      > = {
        1: { startYear: fyStartYear, startMonth: 4, endYear: fyStartYear, endMonth: 6 },
        2: { startYear: fyStartYear, startMonth: 7, endYear: fyStartYear, endMonth: 9 },
        3: { startYear: fyStartYear, startMonth: 10, endYear: fyStartYear, endMonth: 12 },
        4: { startYear: fyStartYear + 1, startMonth: 1, endYear: fyStartYear + 1, endMonth: 3 },
      };
      const span = quarterStartMonths[quarter];
      const lastDay = daysInMonth(span.endYear, span.endMonth);
      return {
        periodKey: `${fyStartYear}-Q${quarter}`,
        financialYear: `${fyStartYear}-${String((fyStartYear + 1) % 100).padStart(2, '0')}`,
        periodType: 'QUARTERLY',
        fromDate: makeIstStartOfDay(span.startYear, span.startMonth, 1),
        toDate: makeIstEndOfDay(span.endYear, span.endMonth, lastDay),
      };
    }

    // 3. Indian FY Annual: YYYY-YY, FYYYYY-YY, or YYYY-YYYY
    const fyMatch = /^(?:FY)?(\d{4})-(\d{2}|\d{4})$/.exec(normalizedKey);
    if (fyMatch) {
      const startYear = Number.parseInt(fyMatch[1], 10);
      const suffix = Number.parseInt(fyMatch[2], 10);
      const expectedTwoDigit = (startYear + 1) % 100;
      const expectedFourDigit = startYear + 1;
      if (
        (fyMatch[2].length === 2 && suffix !== expectedTwoDigit) ||
        (fyMatch[2].length === 4 && suffix !== expectedFourDigit)
      ) {
        throw new BadRequestException(
          `Invalid Indian financial year periodKey: "${periodKey}"`,
        );
      }
      const endYear = startYear + 1;
      const fyLabel = `${startYear}-${String(endYear % 100).padStart(2, '0')}`;
      return {
        periodKey: fyLabel,
        financialYear: fyLabel,
        periodType: 'ANNUAL',
        fromDate: makeIstStartOfDay(startYear, 4, 1),
        toDate: makeIstEndOfDay(endYear, 3, 31),
      };
    }

    throw new BadRequestException(
      `Invalid periodKey "${periodKey}". Expected YYYY-MM, YYYY-Q1..Q4, or YYYY-YY.`,
    );
  }

  // 4. Explicit fromDate / toDate
  if (fromDateInput || toDateInput) {
    if (!fromDateInput || !toDateInput) {
      throw new BadRequestException(
        'Both fromDate and toDate must be provided when periodKey is omitted.',
      );
    }
    const fromDate =
      fromDateInput instanceof Date
        ? fromDateInput
        : parseBoundaryDate(fromDateInput, false);
    const toDate =
      toDateInput instanceof Date
        ? toDateInput
        : parseBoundaryDate(toDateInput, true);

    if (fromDate.getTime() > toDate.getTime()) {
      throw new BadRequestException('fromDate cannot be later than toDate.');
    }

    const fromIst = getIstParts(fromDate);
    const toIst = getIstParts(toDate);
    const fromTag = `${fromIst.year}-${String(fromIst.month).padStart(2, '0')}-${String(fromIst.day).padStart(2, '0')}`;
    const toTag = `${toIst.year}-${String(toIst.month).padStart(2, '0')}-${String(toIst.day).padStart(2, '0')}`;

    return {
      periodKey: `${fromTag}_TO_${toTag}`,
      financialYear: getIndianFyForDate(fromDate),
      periodType: 'CUSTOM',
      fromDate,
      toDate,
    };
  }

  // 5. Default to current IST month or quarter based on filingFrequency
  const nowIst = getIstParts(new Date());
  if (filingFrequency === GstFilingFrequency.QUARTERLY) {
    const fyStartYear = nowIst.month >= 4 ? nowIst.year : nowIst.year - 1;
    let quarter = 1;
    if (nowIst.month >= 4 && nowIst.month <= 6) quarter = 1;
    else if (nowIst.month >= 7 && nowIst.month <= 9) quarter = 2;
    else if (nowIst.month >= 10 && nowIst.month <= 12) quarter = 3;
    else quarter = 4;
    return resolveTaxPeriodRange(`${fyStartYear}-Q${quarter}`, null, null, filingFrequency);
  }

  return resolveTaxPeriodRange(
    `${nowIst.year}-${String(nowIst.month).padStart(2, '0')}`,
    null,
    null,
    filingFrequency,
  );
}

export function determineTaxTypeForPos(
  businessStateCode?: string | null,
  placeOfSupplyStateCode?: string | null,
  isExport?: boolean,
): GstTaxType {
  if (isExport) {
    return 'INTER_STATE';
  }
  const biz = normalizeStateCode(businessStateCode);
  const pos = normalizeStateCode(placeOfSupplyStateCode);
  if (biz && pos && biz !== pos) {
    return 'INTER_STATE';
  }
  return 'INTRA_STATE';
}

export function splitTaxByType(
  taxAmount: Prisma.Decimal.Value,
  taxType: GstTaxType,
): GstTaxSplit {
  const totalTax = roundMoney(taxAmount);

  if (taxType === 'INTER_STATE') {
    return {
      cgstAmount: ZERO,
      sgstAmount: ZERO,
      igstAmount: totalTax,
    };
  }

  const cgstAmount = roundMoney(totalTax.div(TWO));
  const sgstAmount = roundMoney(totalTax.sub(cgstAmount));

  return {
    cgstAmount,
    sgstAmount,
    igstAmount: ZERO,
  };
}

export function classifyGstr1Supply(
  invoice: Gstr1ClassifyInput,
  businessStateCode?: string | null,
): Gstr1SupplyBucket {
  if (invoice.isExport) {
    return 'EXPORT';
  }

  if (
    invoice.gstSupplyCategory &&
    invoice.gstSupplyCategory !== GstSupplyCategory.TAXABLE
  ) {
    return 'NIL_EXEMPT_NON_GST';
  }

  if (isValidGstin(invoice.customerGstin)) {
    return 'B2B';
  }

  const bizState = normalizeStateCode(businessStateCode);
  const posState =
    normalizeStateCode(invoice.placeOfSupplyStateCode) ??
    normalizeStateCode(invoice.customerStateCode);

  const isInterState = Boolean(bizState && posState && bizState !== posState);
  const totalAmount = roundMoney(invoice.totalAmount);

  if (isInterState && totalAmount.gt(B2C_LARGE_THRESHOLD)) {
    return 'B2C_LARGE';
  }

  return 'B2C_OTHERS';
}

function makeTaxBucketsDecimal(
  igst: Prisma.Decimal,
  cgst: Prisma.Decimal,
  sgst: Prisma.Decimal,
  cess: Prisma.Decimal,
): TaxBucketsDecimal {
  return {
    igst,
    cgst,
    sgst,
    cess,
    total: roundMoney(igst.add(cgst).add(sgst).add(cess)),
  };
}

export function computeItcUtilisation(
  liabilityInput: TaxBucketsInput,
  availableItcInput: TaxBucketsInput,
): ItcUtilisationResult {
  let remLiabIgst = Prisma.Decimal.max(roundMoney(liabilityInput.igst), ZERO);
  let remLiabCgst = Prisma.Decimal.max(roundMoney(liabilityInput.cgst), ZERO);
  let remLiabSgst = Prisma.Decimal.max(roundMoney(liabilityInput.sgst), ZERO);
  let remLiabCess = Prisma.Decimal.max(
    roundMoney(liabilityInput.cess ?? 0),
    ZERO,
  );

  let remItcIgst = Prisma.Decimal.max(roundMoney(availableItcInput.igst), ZERO);
  let remItcCgst = Prisma.Decimal.max(roundMoney(availableItcInput.cgst), ZERO);
  let remItcSgst = Prisma.Decimal.max(roundMoney(availableItcInput.sgst), ZERO);
  let remItcCess = Prisma.Decimal.max(
    roundMoney(availableItcInput.cess ?? 0),
    ZERO,
  );

  const liability = makeTaxBucketsDecimal(
    remLiabIgst,
    remLiabCgst,
    remLiabSgst,
    remLiabCess,
  );
  const availableItc = makeTaxBucketsDecimal(
    remItcIgst,
    remItcCgst,
    remItcSgst,
    remItcCess,
  );

  // Step 1: IGST ITC -> IGST -> CGST -> SGST
  const igstFromIgst = Prisma.Decimal.min(remItcIgst, remLiabIgst);
  remItcIgst = roundMoney(remItcIgst.sub(igstFromIgst));
  remLiabIgst = roundMoney(remLiabIgst.sub(igstFromIgst));

  const cgstFromIgst = Prisma.Decimal.min(remItcIgst, remLiabCgst);
  remItcIgst = roundMoney(remItcIgst.sub(cgstFromIgst));
  remLiabCgst = roundMoney(remLiabCgst.sub(cgstFromIgst));

  const sgstFromIgst = Prisma.Decimal.min(remItcIgst, remLiabSgst);
  remItcIgst = roundMoney(remItcIgst.sub(sgstFromIgst));
  remLiabSgst = roundMoney(remLiabSgst.sub(sgstFromIgst));

  // Step 2: CGST ITC -> CGST -> IGST (never SGST)
  const cgstFromCgst = Prisma.Decimal.min(remItcCgst, remLiabCgst);
  remItcCgst = roundMoney(remItcCgst.sub(cgstFromCgst));
  remLiabCgst = roundMoney(remLiabCgst.sub(cgstFromCgst));

  const igstFromCgst = Prisma.Decimal.min(remItcCgst, remLiabIgst);
  remItcCgst = roundMoney(remItcCgst.sub(igstFromCgst));
  remLiabIgst = roundMoney(remLiabIgst.sub(igstFromCgst));

  // Step 3: SGST ITC -> SGST -> IGST (never CGST)
  const sgstFromSgst = Prisma.Decimal.min(remItcSgst, remLiabSgst);
  remItcSgst = roundMoney(remItcSgst.sub(sgstFromSgst));
  remLiabSgst = roundMoney(remLiabSgst.sub(sgstFromSgst));

  const igstFromSgst = Prisma.Decimal.min(remItcSgst, remLiabIgst);
  remItcSgst = roundMoney(remItcSgst.sub(igstFromSgst));
  remLiabIgst = roundMoney(remLiabIgst.sub(igstFromSgst));

  // Step 4: Cess ITC -> Cess
  const cessFromCess = Prisma.Decimal.min(remItcCess, remLiabCess);
  remItcCess = roundMoney(remItcCess.sub(cessFromCess));
  remLiabCess = roundMoney(remLiabCess.sub(cessFromCess));

  const usedIgstTotal = roundMoney(
    igstFromIgst.add(igstFromCgst).add(igstFromSgst),
  );
  const usedCgstTotal = roundMoney(cgstFromIgst.add(cgstFromCgst));
  const usedSgstTotal = roundMoney(sgstFromIgst.add(sgstFromSgst));

  return {
    liability,
    availableItc,
    itcUtilised: {
      igstFromIgst,
      cgstFromIgst,
      sgstFromIgst,
      cgstFromCgst,
      igstFromCgst,
      sgstFromSgst,
      igstFromSgst,
      cessFromCess,
      byHead: makeTaxBucketsDecimal(
        usedIgstTotal,
        usedCgstTotal,
        usedSgstTotal,
        cessFromCess,
      ),
    },
    cashPayable: makeTaxBucketsDecimal(
      remLiabIgst,
      remLiabCgst,
      remLiabSgst,
      remLiabCess,
    ),
    closingItcBalance: makeTaxBucketsDecimal(
      remItcIgst,
      remItcCgst,
      remItcSgst,
      remItcCess,
    ),
  };
}

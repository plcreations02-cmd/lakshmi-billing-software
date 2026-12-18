import { GstFilingFrequency, GstSupplyCategory, Prisma } from '@prisma/client';
import {
  classifyGstr1Supply,
  computeItcUtilisation,
  extractStateCodeFromGstin,
  formatMoney,
  isValidGstin,
  resolveTaxPeriodRange,
  splitTaxByType,
} from './gst.math';

describe('gst.math', () => {
  describe('GSTIN validation and state extraction', () => {
    it('validates well-formed 15-character Indian GSTINs', () => {
      expect(isValidGstin('29ABCDE1234F1Z5')).toBe(true);
      expect(isValidGstin(' 27aaacp1234a1z9 ')).toBe(true);
      expect(extractStateCodeFromGstin('29ABCDE1234F1Z5')).toBe('29');
      expect(extractStateCodeFromGstin(' 27aaacp1234a1z9 ')).toBe('27');
    });

    it('rejects malformed or invalid-state GSTINs', () => {
      expect(isValidGstin('')).toBe(false);
      expect(isValidGstin(null)).toBe(false);
      expect(isValidGstin('00ABCDE1234F1Z5')).toBe(false);
      expect(isValidGstin('45ABCDE1234F1Z5')).toBe(false);
      expect(isValidGstin('29ABCDE1234F1A5')).toBe(false); // 14th char must be Z
      expect(isValidGstin('29ABCDE1234F1Z')).toBe(false);
      expect(extractStateCodeFromGstin('INVALID')).toBeNull();
    });
  });

  describe('resolveTaxPeriodRange', () => {
    it('parses YYYY-MM monthly periods in IST and computes Indian FY', () => {
      const apr = resolveTaxPeriodRange('2026-04');
      expect(apr.periodKey).toBe('2026-04');
      expect(apr.financialYear).toBe('2026-27');
      expect(apr.periodType).toBe('MONTHLY');
      expect(apr.fromDate.toISOString()).toBe('2026-03-31T18:30:00.000Z');
      expect(apr.toDate.toISOString()).toBe('2026-04-30T18:29:59.999Z');

      const feb = resolveTaxPeriodRange('2027-02');
      expect(feb.financialYear).toBe('2026-27');
      expect(feb.toDate.toISOString()).toBe('2027-02-28T18:29:59.999Z');
    });

    it('parses YYYY-Q1..Q4 Indian FY quarterly periods', () => {
      const q1 = resolveTaxPeriodRange('2026-Q1');
      expect(q1.periodType).toBe('QUARTERLY');
      expect(q1.financialYear).toBe('2026-27');
      expect(q1.fromDate.toISOString()).toBe('2026-03-31T18:30:00.000Z');
      expect(q1.toDate.toISOString()).toBe('2026-06-30T18:29:59.999Z');

      const q4 = resolveTaxPeriodRange('2026-Q4');
      expect(q4.financialYear).toBe('2026-27');
      expect(q4.fromDate.toISOString()).toBe('2026-12-31T18:30:00.000Z');
      expect(q4.toDate.toISOString()).toBe('2027-03-31T18:29:59.999Z');
    });

    it('parses April-March FY periods', () => {
      const fy = resolveTaxPeriodRange('FY2026-27');
      expect(fy.periodKey).toBe('2026-27');
      expect(fy.periodType).toBe('ANNUAL');
      expect(fy.fromDate.toISOString()).toBe('2026-03-31T18:30:00.000Z');
      expect(fy.toDate.toISOString()).toBe('2027-03-31T18:29:59.999Z');
    });

    it('resolves explicit fromDate and toDate and rejects invalid keys', () => {
      const custom = resolveTaxPeriodRange(
        undefined,
        '2026-05-01',
        '2026-05-15',
        GstFilingFrequency.MONTHLY,
      );
      expect(custom.periodType).toBe('CUSTOM');
      expect(custom.financialYear).toBe('2026-27');

      expect(() => resolveTaxPeriodRange('2026-13')).toThrow();
      expect(() => resolveTaxPeriodRange('2026-28')).toThrow();
    });
  });

  describe('classifyGstr1Supply', () => {
    it('classifies EXPORT, NIL_EXEMPT_NON_GST, B2B, B2C_LARGE, and B2C_OTHERS', () => {
      expect(
        classifyGstr1Supply(
          {
            isExport: true,
            customerGstin: '27ABCDE1234F1Z5',
            gstSupplyCategory: GstSupplyCategory.ZERO_RATED,
            totalAmount: 100000,
          },
          '29',
        ),
      ).toBe('EXPORT');

      expect(
        classifyGstr1Supply(
          {
            gstSupplyCategory: GstSupplyCategory.EXEMPT,
            customerGstin: '29ABCDE1234F1Z5',
            totalAmount: 5000,
          },
          '29',
        ),
      ).toBe('NIL_EXEMPT_NON_GST');

      expect(
        classifyGstr1Supply(
          {
            customerGstin: '29ABCDE1234F1Z5',
            gstSupplyCategory: GstSupplyCategory.TAXABLE,
            totalAmount: 12000,
          },
          '29',
        ),
      ).toBe('B2B');

      expect(
        classifyGstr1Supply(
          {
            customerGstin: null,
            placeOfSupplyStateCode: '27',
            gstSupplyCategory: GstSupplyCategory.TAXABLE,
            totalAmount: 260000,
          },
          '29',
        ),
      ).toBe('B2C_LARGE');

      expect(
        classifyGstr1Supply(
          {
            customerGstin: null,
            placeOfSupplyStateCode: '27',
            gstSupplyCategory: GstSupplyCategory.TAXABLE,
            totalAmount: 250000,
          },
          '29',
        ),
      ).toBe('B2C_OTHERS');

      expect(
        classifyGstr1Supply(
          {
            customerGstin: null,
            placeOfSupplyStateCode: '29',
            gstSupplyCategory: GstSupplyCategory.TAXABLE,
            totalAmount: 500000,
          },
          '29',
        ),
      ).toBe('B2C_OTHERS');
    });
  });

  describe('splitTaxByType', () => {
    it('splits INTRA_STATE 50/50 with odd-paise remainder on SGST', () => {
      const split = splitTaxByType(new Prisma.Decimal('10.01'), 'INTRA_STATE');
      expect(formatMoney(split.cgstAmount)).toBe('5.01');
      expect(formatMoney(split.sgstAmount)).toBe('5.00');
      expect(formatMoney(split.igstAmount)).toBe('0.00');
    });

    it('assigns full amount to IGST for INTER_STATE', () => {
      const split = splitTaxByType(new Prisma.Decimal('180.00'), 'INTER_STATE');
      expect(formatMoney(split.cgstAmount)).toBe('0.00');
      expect(formatMoney(split.sgstAmount)).toBe('0.00');
      expect(formatMoney(split.igstAmount)).toBe('180.00');
    });
  });

  describe('computeItcUtilisation', () => {
    it('applies standard Indian GST offset order (IGST->IGST/CGST/SGST, CGST->CGST/IGST, SGST->SGST/IGST)', () => {
      const result = computeItcUtilisation(
        { igst: 1000, cgst: 800, sgst: 800, cess: 100 },
        { igst: 1500, cgst: 400, sgst: 200, cess: 40 },
      );

      // IGST ITC (1500): 1000 -> IGST, 500 -> CGST, 0 -> SGST
      expect(formatMoney(result.itcUtilised.igstFromIgst)).toBe('1000.00');
      expect(formatMoney(result.itcUtilised.cgstFromIgst)).toBe('500.00');
      expect(formatMoney(result.itcUtilised.sgstFromIgst)).toBe('0.00');

      // CGST ITC (400): remaining CGST liability is 300 -> 300 used, remaining 100 CGST ITC cannot pay SGST
      expect(formatMoney(result.itcUtilised.cgstFromCgst)).toBe('300.00');
      expect(formatMoney(result.itcUtilised.igstFromCgst)).toBe('0.00');

      // SGST ITC (200): remaining SGST liability is 800 -> 200 used
      expect(formatMoney(result.itcUtilised.sgstFromSgst)).toBe('200.00');

      // Cash payable: IGST 0, CGST 0, SGST 600, Cess 60
      expect(formatMoney(result.cashPayable.igst)).toBe('0.00');
      expect(formatMoney(result.cashPayable.cgst)).toBe('0.00');
      expect(formatMoney(result.cashPayable.sgst)).toBe('600.00');
      expect(formatMoney(result.cashPayable.cess)).toBe('60.00');
      expect(formatMoney(result.cashPayable.total)).toBe('660.00');

      // Closing ITC: 100 CGST ITC remains unutilised because CGST cannot offset SGST
      expect(formatMoney(result.closingItcBalance.cgst)).toBe('100.00');
      expect(formatMoney(result.closingItcBalance.igst)).toBe('0.00');
      expect(formatMoney(result.closingItcBalance.sgst)).toBe('0.00');
    });

    it('uses CGST and SGST ITC against remaining IGST liability when IGST ITC is insufficient', () => {
      const result = computeItcUtilisation(
        { igst: 1000, cgst: 200, sgst: 200 },
        { igst: 300, cgst: 500, sgst: 600 },
      );

      expect(formatMoney(result.itcUtilised.igstFromIgst)).toBe('300.00');
      expect(formatMoney(result.itcUtilised.cgstFromCgst)).toBe('200.00');
      expect(formatMoney(result.itcUtilised.igstFromCgst)).toBe('300.00');
      expect(formatMoney(result.itcUtilised.sgstFromSgst)).toBe('200.00');
      expect(formatMoney(result.itcUtilised.igstFromSgst)).toBe('400.00');
      expect(formatMoney(result.cashPayable.total)).toBe('0.00');
      expect(formatMoney(result.closingItcBalance.total)).toBe('0.00');
    });
  });
});

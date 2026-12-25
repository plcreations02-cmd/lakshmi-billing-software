import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  GstFilingFrequency,
  GstFilingStatus,
  GstRegistrationType,
  GstReturnType,
  GstSupplyCategory,
  InvoiceStatus,
  ItcEligibilityStatus,
  JournalStatus,
  Prisma,
  PurchaseReturnStatus,
  SalesReturnStatus,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  buildMultiSectionCsvBuffer,
  buildXlsxBuffer,
  CsvSectionData,
  XlsxSheetData,
} from './gst-xlsx.util';
import {
  classifyGstr1Supply,
  computeItcUtilisation,
  determineTaxTypeForPos,
  extractStateCodeFromGstin,
  formatMoney,
  isValidGstin,
  normalizeGstin,
  normalizeStateCode,
  ResolvedTaxPeriod,
  resolveTaxPeriodRange,
  roundMoney,
  splitTaxByType,
  toDecimal,
  ZERO,
} from './gst.math';
import {
  FileGstFilingInput,
  GstExportQuery,
  GstReportQuery,
  ListGstFilingsQuery,
  ReopenGstFilingInput,
  ReviewGstFilingInput,
  UpdateGstSettingInput,
} from './gst.schemas';

interface TaxSummaryTotals {
  taxableValue: Prisma.Decimal;
  cgstAmount: Prisma.Decimal;
  sgstAmount: Prisma.Decimal;
  igstAmount: Prisma.Decimal;
  cessAmount: Prisma.Decimal;
  totalTax: Prisma.Decimal;
  totalAmount: Prisma.Decimal;
}

function emptyTaxTotals(): TaxSummaryTotals {
  return {
    taxableValue: ZERO,
    cgstAmount: ZERO,
    sgstAmount: ZERO,
    igstAmount: ZERO,
    cessAmount: ZERO,
    totalTax: ZERO,
    totalAmount: ZERO,
  };
}

function addToTaxTotals(
  target: TaxSummaryTotals,
  delta: {
    taxableValue: Prisma.Decimal;
    cgstAmount: Prisma.Decimal;
    sgstAmount: Prisma.Decimal;
    igstAmount: Prisma.Decimal;
    cessAmount: Prisma.Decimal;
    totalTax: Prisma.Decimal;
    totalAmount: Prisma.Decimal;
  },
): void {
  target.taxableValue = roundMoney(target.taxableValue.add(delta.taxableValue));
  target.cgstAmount = roundMoney(target.cgstAmount.add(delta.cgstAmount));
  target.sgstAmount = roundMoney(target.sgstAmount.add(delta.sgstAmount));
  target.igstAmount = roundMoney(target.igstAmount.add(delta.igstAmount));
  target.cessAmount = roundMoney(target.cessAmount.add(delta.cessAmount));
  target.totalTax = roundMoney(target.totalTax.add(delta.totalTax));
  target.totalAmount = roundMoney(target.totalAmount.add(delta.totalAmount));
}

function serializeTaxTotals(t: TaxSummaryTotals) {
  return {
    taxableValue: formatMoney(t.taxableValue),
    cgstAmount: formatMoney(t.cgstAmount),
    sgstAmount: formatMoney(t.sgstAmount),
    igstAmount: formatMoney(t.igstAmount),
    cessAmount: formatMoney(t.cessAmount),
    totalTax: formatMoney(t.totalTax),
    totalAmount: formatMoney(t.totalAmount),
  };
}

@Injectable()
export class GstService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly notificationsService?: NotificationsService,
  ) {}

  // --- Settings ---

  async getSettings(businessId: string) {
    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: {
        id: true,
        name: true,
        legalName: true,
        gstin: true,
        stateCode: true,
        gstSetting: true,
      },
    });

    if (!business) {
      throw new NotFoundException('Business not found');
    }

    const setting = business.gstSetting;
    const gstin = setting?.gstin ?? business.gstin ?? null;
    const stateCode =
      setting?.stateCode ??
      business.stateCode ??
      extractStateCodeFromGstin(gstin) ??
      null;

    return {
      id: setting?.id ?? null,
      businessId: business.id,
      gstin,
      legalName: setting?.legalName ?? business.legalName,
      tradeName: setting?.tradeName ?? business.name,
      stateCode,
      registrationType: setting?.registrationType ?? GstRegistrationType.REGULAR,
      filingFrequency: setting?.filingFrequency ?? GstFilingFrequency.MONTHLY,
      defaultPlaceOfSupply: setting?.defaultPlaceOfSupply ?? stateCode,
      reverseChargeDefault: setting?.reverseChargeDefault ?? false,
      compositionRate: setting?.compositionRate
        ? formatMoney(setting.compositionRate)
        : null,
      updatedAt: setting?.updatedAt ?? null,
    };
  }

  async updateSettings(
    businessId: string,
    userId: string,
    input: UpdateGstSettingInput,
  ) {
    const existingBusiness = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: {
        id: true,
        name: true,
        legalName: true,
        gstin: true,
        stateCode: true,
        gstSetting: true,
      },
    });

    if (!existingBusiness) {
      throw new NotFoundException('Business not found');
    }

    const nextGstin =
      input.gstin !== undefined
        ? normalizeGstin(input.gstin)
        : normalizeGstin(
            existingBusiness.gstSetting?.gstin ?? existingBusiness.gstin,
          );

    if (nextGstin && !isValidGstin(nextGstin)) {
      throw new BadRequestException(
        'Invalid GSTIN format (expected 15-character Indian GSTIN)',
      );
    }

    const gstinStateCode = nextGstin
      ? extractStateCodeFromGstin(nextGstin)
      : null;

    let nextStateCode: string | null;
    if (input.stateCode !== undefined) {
      nextStateCode = normalizeStateCode(input.stateCode);
    } else if (gstinStateCode && input.gstin !== undefined) {
      nextStateCode = gstinStateCode;
    } else {
      nextStateCode = normalizeStateCode(
        existingBusiness.gstSetting?.stateCode ?? existingBusiness.stateCode,
      );
    }

    if (gstinStateCode && nextStateCode && gstinStateCode !== nextStateCode) {
      throw new BadRequestException(
        `GSTIN state code "${gstinStateCode}" does not match stateCode "${nextStateCode}"`,
      );
    }

    const nextLegalName =
      input.legalName !== undefined
        ? input.legalName
        : (existingBusiness.gstSetting?.legalName ?? existingBusiness.legalName);

    const nextTradeName =
      input.tradeName !== undefined
        ? input.tradeName
        : (existingBusiness.gstSetting?.tradeName ?? existingBusiness.name);

    const nextDefaultPos =
      input.defaultPlaceOfSupply !== undefined
        ? normalizeStateCode(input.defaultPlaceOfSupply)
        : (existingBusiness.gstSetting?.defaultPlaceOfSupply ?? nextStateCode);

    const nextCompositionRate =
      input.compositionRate !== undefined
        ? input.compositionRate === null
          ? null
          : new Prisma.Decimal(input.compositionRate)
        : (existingBusiness.gstSetting?.compositionRate ?? null);

    await this.prisma.$transaction(async (tx) => {
      const saved = await tx.gstSetting.upsert({
        where: { businessId },
        create: {
          businessId,
          gstin: nextGstin,
          legalName: nextLegalName,
          tradeName: nextTradeName,
          stateCode: nextStateCode,
          registrationType:
            input.registrationType ?? GstRegistrationType.REGULAR,
          filingFrequency: input.filingFrequency ?? GstFilingFrequency.MONTHLY,
          defaultPlaceOfSupply: nextDefaultPos,
          reverseChargeDefault: input.reverseChargeDefault ?? false,
          compositionRate: nextCompositionRate,
          updatedByUserId: userId,
        },
        update: {
          gstin: nextGstin,
          legalName: nextLegalName,
          tradeName: nextTradeName,
          stateCode: nextStateCode,
          ...(input.registrationType !== undefined
            ? { registrationType: input.registrationType }
            : {}),
          ...(input.filingFrequency !== undefined
            ? { filingFrequency: input.filingFrequency }
            : {}),
          defaultPlaceOfSupply: nextDefaultPos,
          ...(input.reverseChargeDefault !== undefined
            ? { reverseChargeDefault: input.reverseChargeDefault }
            : {}),
          compositionRate: nextCompositionRate,
          updatedByUserId: userId,
        },
      });

      await tx.business.update({
        where: { id: businessId },
        data: {
          gstin: nextGstin,
          stateCode: nextStateCode,
          ...(nextLegalName ? { legalName: nextLegalName } : {}),
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId: userId,
          action: 'GST_SETTINGS_UPDATED',
          entityType: 'GstSetting',
          entityId: saved.id,
          payload: {
            gstin: saved.gstin,
            stateCode: saved.stateCode,
            registrationType: saved.registrationType,
            filingFrequency: saved.filingFrequency,
          },
        },
      });
    });

    return this.getSettings(businessId);
  }

  // --- Shared Context ---

  private async loadBusinessContext(
    businessId: string,
    branchId?: string | null,
  ) {
    if (branchId) {
      const branch = await this.prisma.branch.findFirst({
        where: { id: branchId, businessId },
        select: { id: true },
      });
      if (!branch) {
        throw new NotFoundException('Branch not found for this business');
      }
    }

    const settings = await this.getSettings(businessId);
    return {
      ...settings,
      branchId: branchId ?? null,
    };
  }

  private computeItemsCess(
    items: Array<{
      lineTotal: Prisma.Decimal;
      taxAmount: Prisma.Decimal;
      product: { cessRate: Prisma.Decimal };
    }>,
  ): Prisma.Decimal {
    let totalCess = ZERO;
    for (const item of items) {
      const cessRate = toDecimal(item.product.cessRate);
      if (cessRate.gt(ZERO)) {
        const itemTaxable = Prisma.Decimal.max(
          roundMoney(toDecimal(item.lineTotal).sub(item.taxAmount)),
          ZERO,
        );
        totalCess = roundMoney(
          totalCess.add(roundMoney(itemTaxable.mul(cessRate).div(100))),
        );
      }
    }
    return totalCess;
  }

  // --- GSTR-1 ---

  async getGstr1(businessId: string, query: GstReportQuery) {
    const ctx = await this.loadBusinessContext(businessId, query.branchId);
    const period = resolveTaxPeriodRange(
      query.periodKey,
      query.fromDate,
      query.toDate,
      ctx.filingFrequency,
    );

    const branchFilter = ctx.branchId ? { branchId: ctx.branchId } : {};

    const [
      invoices,
      cancelledInvoicesCount,
      salesReturns,
      cancelledReturnsCount,
    ] = await Promise.all([
      this.prisma.salesInvoice.findMany({
        where: {
          businessId,
          status: { not: InvoiceStatus.CANCELLED },
          issuedAt: { gte: period.fromDate, lte: period.toDate },
          ...branchFilter,
        },
        include: {
          customer: {
            select: {
              id: true,
              name: true,
              gstin: true,
              stateCode: true,
            },
          },
          items: {
            include: {
              product: {
                select: {
                  id: true,
                  name: true,
                  hsnCode: true,
                  unit: true,
                  cessRate: true,
                  gstSupplyCategory: true,
                },
              },
            },
          },
        },
        orderBy: [{ issuedAt: 'asc' }, { invoiceNumber: 'asc' }],
      }),
      this.prisma.salesInvoice.count({
        where: {
          businessId,
          status: InvoiceStatus.CANCELLED,
          issuedAt: { gte: period.fromDate, lte: period.toDate },
          ...branchFilter,
        },
      }),
      this.prisma.salesReturn.findMany({
        where: {
          businessId,
          status: SalesReturnStatus.APPROVED,
          cancelledAt: null,
          returnedAt: { gte: period.fromDate, lte: period.toDate },
          ...branchFilter,
        },
        include: {
          customer: {
            select: {
              id: true,
              name: true,
              gstin: true,
              stateCode: true,
            },
          },
          originalInvoice: {
            select: {
              id: true,
              invoiceNumber: true,
              issuedAt: true,
              placeOfSupplyStateCode: true,
              isExport: true,
              gstSupplyCategory: true,
            },
          },
          items: {
            include: {
              product: {
                select: {
                  id: true,
                  name: true,
                  hsnCode: true,
                  unit: true,
                  cessRate: true,
                },
              },
            },
          },
        },
        orderBy: [{ returnedAt: 'asc' }, { creditNoteNumber: 'asc' }],
      }),
      this.prisma.salesReturn.count({
        where: {
          businessId,
          status: SalesReturnStatus.CANCELLED,
          returnedAt: { gte: period.fromDate, lte: period.toDate },
          ...branchFilter,
        },
      }),
    ]);

    const warnings: Array<{
      code: string;
      message: string;
      documentNumber?: string;
    }> = [];

    if (!ctx.gstin) {
      warnings.push({
        code: 'MISSING_BUSINESS_GSTIN',
        message: 'Business GSTIN is not configured in GST settings.',
      });
    }
    if (!ctx.stateCode) {
      warnings.push({
        code: 'MISSING_BUSINESS_STATE_CODE',
        message:
          'Business state code is not configured; intra/inter-state classification may default to INTRA_STATE.',
      });
    }

    const b2b: Array<Record<string, unknown>> = [];
    const b2cLarge: Array<Record<string, unknown>> = [];
    const b2cOthersInvoices: Array<Record<string, unknown>> = [];
    const b2cOthersSummaryMap = new Map<
      string,
      {
        placeOfSupplyStateCode: string;
        taxRate: string;
        taxableValue: Prisma.Decimal;
        cgstAmount: Prisma.Decimal;
        sgstAmount: Prisma.Decimal;
        igstAmount: Prisma.Decimal;
        cessAmount: Prisma.Decimal;
        invoiceCount: number;
      }
    >();
    const exportsList: Array<Record<string, unknown>> = [];
    const nilExemptMap = new Map<
      GstSupplyCategory,
      {
        supplyCategory: GstSupplyCategory;
        invoiceCount: number;
        taxableValue: Prisma.Decimal;
        totalAmount: Prisma.Decimal;
      }
    >();

    const hsnMap = new Map<
      string,
      {
        hsnCode: string;
        description: string;
        uqc: string;
        taxRate: string;
        totalQuantity: Prisma.Decimal;
        taxableValue: Prisma.Decimal;
        cgstAmount: Prisma.Decimal;
        sgstAmount: Prisma.Decimal;
        igstAmount: Prisma.Decimal;
        cessAmount: Prisma.Decimal;
        totalValue: Prisma.Decimal;
      }
    >();

    const grossTotals = emptyTaxTotals();
    const creditNotesTotals = emptyTaxTotals();

    for (const inv of invoices) {
      const pos =
        normalizeStateCode(inv.placeOfSupplyStateCode) ??
        normalizeStateCode(inv.customer.stateCode) ??
        extractStateCodeFromGstin(inv.customer.gstin) ??
        normalizeStateCode(ctx.stateCode);

      if (!pos) {
        warnings.push({
          code: 'MISSING_PLACE_OF_SUPPLY',
          message: `Invoice ${inv.invoiceNumber} is missing place of supply state code.`,
          documentNumber: inv.invoiceNumber,
        });
      }

      if (inv.customer.gstin && !isValidGstin(inv.customer.gstin)) {
        warnings.push({
          code: 'INVALID_CUSTOMER_GSTIN',
          message: `Customer "${inv.customer.name}" on invoice ${inv.invoiceNumber} has invalid GSTIN "${inv.customer.gstin}".`,
          documentNumber: inv.invoiceNumber,
        });
      }

      const taxType = determineTaxTypeForPos(ctx.stateCode, pos, inv.isExport);
      const totalAmount = roundMoney(inv.totalAmount);
      const totalTax = roundMoney(inv.taxAmount);
      const taxableValue = Prisma.Decimal.max(
        roundMoney(totalAmount.sub(totalTax)),
        ZERO,
      );
      const split = splitTaxByType(totalTax, taxType);
      const cessAmount = this.computeItemsCess(inv.items);

      addToTaxTotals(grossTotals, {
        taxableValue,
        cgstAmount: split.cgstAmount,
        sgstAmount: split.sgstAmount,
        igstAmount: split.igstAmount,
        cessAmount,
        totalTax,
        totalAmount,
      });

      const bucket = classifyGstr1Supply(
        {
          customerGstin: inv.customer.gstin,
          isExport: inv.isExport,
          gstSupplyCategory: inv.gstSupplyCategory,
          placeOfSupplyStateCode: pos,
          customerStateCode: inv.customer.stateCode,
          totalAmount,
        },
        ctx.stateCode,
      );

      const baseRow = {
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        issuedAt: inv.issuedAt.toISOString(),
        customerName: inv.customer.name,
        customerGstin: normalizeGstin(inv.customer.gstin),
        placeOfSupplyStateCode: pos,
        taxType,
        isReverseCharge: inv.isReverseCharge,
        gstSupplyCategory: inv.gstSupplyCategory,
        taxableValue: formatMoney(taxableValue),
        cgstAmount: formatMoney(split.cgstAmount),
        sgstAmount: formatMoney(split.sgstAmount),
        igstAmount: formatMoney(split.igstAmount),
        cessAmount: formatMoney(cessAmount),
        totalTax: formatMoney(totalTax),
        totalAmount: formatMoney(totalAmount),
      };

      if (bucket === 'B2B') {
        b2b.push(baseRow);
      } else if (bucket === 'B2C_LARGE') {
        b2cLarge.push(baseRow);
      } else if (bucket === 'EXPORT') {
        exportsList.push({
          ...baseRow,
          exportType: totalTax.gt(ZERO) ? 'WPAY' : 'WOPAY',
        });
      } else if (bucket === 'NIL_EXEMPT_NON_GST') {
        const existingNil = nilExemptMap.get(inv.gstSupplyCategory) ?? {
          supplyCategory: inv.gstSupplyCategory,
          invoiceCount: 0,
          taxableValue: ZERO,
          totalAmount: ZERO,
        };
        existingNil.invoiceCount += 1;
        existingNil.taxableValue = roundMoney(
          existingNil.taxableValue.add(taxableValue),
        );
        existingNil.totalAmount = roundMoney(
          existingNil.totalAmount.add(totalAmount),
        );
        nilExemptMap.set(inv.gstSupplyCategory, existingNil);
      } else {
        b2cOthersInvoices.push(baseRow);
        // Group B2C Others by POS + rate
        const itemRates = new Set(
          inv.items.map((it) => roundMoney(it.taxRate).toFixed(2)),
        );
        const rateLabel =
          itemRates.size === 1 ? Array.from(itemRates)[0] : 'MIXED';
        const key = `${pos ?? 'NA'}::${rateLabel}`;
        const existing = b2cOthersSummaryMap.get(key) ?? {
          placeOfSupplyStateCode: pos ?? 'NA',
          taxRate: rateLabel,
          taxableValue: ZERO,
          cgstAmount: ZERO,
          sgstAmount: ZERO,
          igstAmount: ZERO,
          cessAmount: ZERO,
          invoiceCount: 0,
        };
        existing.invoiceCount += 1;
        existing.taxableValue = roundMoney(existing.taxableValue.add(taxableValue));
        existing.cgstAmount = roundMoney(existing.cgstAmount.add(split.cgstAmount));
        existing.sgstAmount = roundMoney(existing.sgstAmount.add(split.sgstAmount));
        existing.igstAmount = roundMoney(existing.igstAmount.add(split.igstAmount));
        existing.cessAmount = roundMoney(existing.cessAmount.add(cessAmount));
        b2cOthersSummaryMap.set(key, existing);
      }

      // HSN accumulation
      for (const item of inv.items) {
        const hsnCode = item.product.hsnCode?.trim() || 'UNSPECIFIED';
        if (hsnCode === 'UNSPECIFIED') {
          warnings.push({
            code: 'MISSING_HSN_CODE',
            message: `Product "${item.product.name}" on invoice ${inv.invoiceNumber} has no HSN code.`,
            documentNumber: inv.invoiceNumber,
          });
        }
        const uqc = item.product.unit?.trim().toUpperCase() || 'PCS';
        const rate = roundMoney(item.taxRate).toFixed(2);
        const hsnKey = `${hsnCode}::${uqc}::${rate}`;
        const itemTax = roundMoney(item.taxAmount);
        const itemLineTotal = roundMoney(item.lineTotal);
        const itemTaxable = Prisma.Decimal.max(
          roundMoney(itemLineTotal.sub(itemTax)),
          ZERO,
        );
        const itemSplit = splitTaxByType(itemTax, taxType);
        const itemCess = toDecimal(item.product.cessRate).gt(ZERO)
          ? roundMoney(itemTaxable.mul(item.product.cessRate).div(100))
          : ZERO;

        const existingHsn = hsnMap.get(hsnKey) ?? {
          hsnCode,
          description: item.product.name,
          uqc,
          taxRate: rate,
          totalQuantity: ZERO,
          taxableValue: ZERO,
          cgstAmount: ZERO,
          sgstAmount: ZERO,
          igstAmount: ZERO,
          cessAmount: ZERO,
          totalValue: ZERO,
        };
        existingHsn.totalQuantity = existingHsn.totalQuantity
          .add(item.quantity)
          .toDecimalPlaces(3, Prisma.Decimal.ROUND_HALF_UP);
        existingHsn.taxableValue = roundMoney(
          existingHsn.taxableValue.add(itemTaxable),
        );
        existingHsn.cgstAmount = roundMoney(
          existingHsn.cgstAmount.add(itemSplit.cgstAmount),
        );
        existingHsn.sgstAmount = roundMoney(
          existingHsn.sgstAmount.add(itemSplit.sgstAmount),
        );
        existingHsn.igstAmount = roundMoney(
          existingHsn.igstAmount.add(itemSplit.igstAmount),
        );
        existingHsn.cessAmount = roundMoney(
          existingHsn.cessAmount.add(itemCess),
        );
        existingHsn.totalValue = roundMoney(
          existingHsn.totalValue.add(itemLineTotal),
        );
        hsnMap.set(hsnKey, existingHsn);
      }
    }

    const cdnr: Array<Record<string, unknown>> = [];
    const cdnur: Array<Record<string, unknown>> = [];

    for (const ret of salesReturns) {
      const pos =
        normalizeStateCode(ret.originalInvoice.placeOfSupplyStateCode) ??
        normalizeStateCode(ret.customer.stateCode) ??
        extractStateCodeFromGstin(ret.customer.gstin) ??
        normalizeStateCode(ctx.stateCode);

      const taxType =
        ret.gstType === 'INTER_STATE' ? 'INTER_STATE' : 'INTRA_STATE';
      const totalAmount = roundMoney(ret.totalAmount);
      const totalTax = roundMoney(ret.taxAmount);
      const taxableValue = Prisma.Decimal.max(
        roundMoney(totalAmount.sub(totalTax)),
        ZERO,
      );

      let cgst = roundMoney(ret.cgstAmount);
      let sgst = roundMoney(ret.sgstAmount);
      let igst = roundMoney(ret.igstAmount);
      if (
        totalTax.gt(ZERO) &&
        cgst.eq(ZERO) &&
        sgst.eq(ZERO) &&
        igst.eq(ZERO)
      ) {
        const fallbackSplit = splitTaxByType(totalTax, taxType);
        cgst = fallbackSplit.cgstAmount;
        sgst = fallbackSplit.sgstAmount;
        igst = fallbackSplit.igstAmount;
      }

      const cessAmount = this.computeItemsCess(ret.items);

      addToTaxTotals(creditNotesTotals, {
        taxableValue,
        cgstAmount: cgst,
        sgstAmount: sgst,
        igstAmount: igst,
        cessAmount,
        totalTax,
        totalAmount,
      });

      const noteRow = {
        salesReturnId: ret.id,
        creditNoteNumber: ret.creditNoteNumber,
        noteType: 'CREDIT_NOTE',
        returnedAt: ret.returnedAt.toISOString(),
        originalInvoiceId: ret.originalInvoiceId,
        originalInvoiceNumber: ret.originalInvoice.invoiceNumber,
        originalInvoiceDate: ret.originalInvoice.issuedAt.toISOString(),
        customerName: ret.customer.name,
        customerGstin: normalizeGstin(ret.customer.gstin),
        placeOfSupplyStateCode: pos,
        taxType,
        reason: ret.reason,
        taxableValue: formatMoney(taxableValue),
        cgstAmount: formatMoney(cgst),
        sgstAmount: formatMoney(sgst),
        igstAmount: formatMoney(igst),
        cessAmount: formatMoney(cessAmount),
        totalTax: formatMoney(totalTax),
        totalAmount: formatMoney(totalAmount),
      };

      if (isValidGstin(ret.customer.gstin)) {
        cdnr.push(noteRow);
      } else {
        cdnur.push(noteRow);
      }

      // Subtract returned quantities/values from HSN summary
      for (const item of ret.items) {
        const hsnCode = item.product.hsnCode?.trim() || 'UNSPECIFIED';
        const uqc = item.product.unit?.trim().toUpperCase() || 'PCS';
        const rate = roundMoney(item.taxRate).toFixed(2);
        const hsnKey = `${hsnCode}::${uqc}::${rate}`;
        const itemTax = roundMoney(item.taxAmount);
        const itemLineTotal = roundMoney(item.lineTotal);
        const itemTaxable = Prisma.Decimal.max(
          roundMoney(itemLineTotal.sub(itemTax)),
          ZERO,
        );
        const itemSplit = splitTaxByType(itemTax, taxType);
        const itemCess = toDecimal(item.product.cessRate).gt(ZERO)
          ? roundMoney(itemTaxable.mul(item.product.cessRate).div(100))
          : ZERO;

        const existingHsn = hsnMap.get(hsnKey) ?? {
          hsnCode,
          description: item.product.name,
          uqc,
          taxRate: rate,
          totalQuantity: ZERO,
          taxableValue: ZERO,
          cgstAmount: ZERO,
          sgstAmount: ZERO,
          igstAmount: ZERO,
          cessAmount: ZERO,
          totalValue: ZERO,
        };
        existingHsn.totalQuantity = existingHsn.totalQuantity
          .sub(item.quantity)
          .toDecimalPlaces(3, Prisma.Decimal.ROUND_HALF_UP);
        existingHsn.taxableValue = roundMoney(
          existingHsn.taxableValue.sub(itemTaxable),
        );
        existingHsn.cgstAmount = roundMoney(
          existingHsn.cgstAmount.sub(itemSplit.cgstAmount),
        );
        existingHsn.sgstAmount = roundMoney(
          existingHsn.sgstAmount.sub(itemSplit.sgstAmount),
        );
        existingHsn.igstAmount = roundMoney(
          existingHsn.igstAmount.sub(itemSplit.igstAmount),
        );
        existingHsn.cessAmount = roundMoney(
          existingHsn.cessAmount.sub(itemCess),
        );
        existingHsn.totalValue = roundMoney(
          existingHsn.totalValue.sub(itemLineTotal),
        );
        hsnMap.set(hsnKey, existingHsn);
      }
    }

    const netTotals: TaxSummaryTotals = {
      taxableValue: roundMoney(
        grossTotals.taxableValue.sub(creditNotesTotals.taxableValue),
      ),
      cgstAmount: roundMoney(
        grossTotals.cgstAmount.sub(creditNotesTotals.cgstAmount),
      ),
      sgstAmount: roundMoney(
        grossTotals.sgstAmount.sub(creditNotesTotals.sgstAmount),
      ),
      igstAmount: roundMoney(
        grossTotals.igstAmount.sub(creditNotesTotals.igstAmount),
      ),
      cessAmount: roundMoney(
        grossTotals.cessAmount.sub(creditNotesTotals.cessAmount),
      ),
      totalTax: roundMoney(grossTotals.totalTax.sub(creditNotesTotals.totalTax)),
      totalAmount: roundMoney(
        grossTotals.totalAmount.sub(creditNotesTotals.totalAmount),
      ),
    };

    const hsnSummary = Array.from(hsnMap.values())
      .sort((a, b) => a.hsnCode.localeCompare(b.hsnCode))
      .map((row) => ({
        hsnCode: row.hsnCode,
        description: row.description,
        uqc: row.uqc,
        taxRate: row.taxRate,
        totalQuantity: row.totalQuantity.toFixed(3),
        taxableValue: formatMoney(row.taxableValue),
        cgstAmount: formatMoney(row.cgstAmount),
        sgstAmount: formatMoney(row.sgstAmount),
        igstAmount: formatMoney(row.igstAmount),
        cessAmount: formatMoney(row.cessAmount),
        totalValue: formatMoney(row.totalValue),
      }));

    const b2cOthersSummary = Array.from(b2cOthersSummaryMap.values()).map(
      (row) => ({
        placeOfSupplyStateCode: row.placeOfSupplyStateCode,
        taxRate: row.taxRate,
        invoiceCount: row.invoiceCount,
        taxableValue: formatMoney(row.taxableValue),
        cgstAmount: formatMoney(row.cgstAmount),
        sgstAmount: formatMoney(row.sgstAmount),
        igstAmount: formatMoney(row.igstAmount),
        cessAmount: formatMoney(row.cessAmount),
      }),
    );

    const nilExemptNonGst = Array.from(nilExemptMap.values()).map((row) => ({
      supplyCategory: row.supplyCategory,
      invoiceCount: row.invoiceCount,
      taxableValue: formatMoney(row.taxableValue),
      totalAmount: formatMoney(row.totalAmount),
    }));

    const documentSummary = [
      {
        documentType: 'Invoices for outward supply',
        netIssued: invoices.length,
        cancelled: cancelledInvoicesCount,
        totalIssued: invoices.length + cancelledInvoicesCount,
        fromNumber: invoices.length > 0 ? invoices[0].invoiceNumber : null,
        toNumber:
          invoices.length > 0
            ? invoices[invoices.length - 1].invoiceNumber
            : null,
      },
      {
        documentType: 'Credit Notes',
        netIssued: salesReturns.length,
        cancelled: cancelledReturnsCount,
        totalIssued: salesReturns.length + cancelledReturnsCount,
        fromNumber:
          salesReturns.length > 0 ? salesReturns[0].creditNoteNumber : null,
        toNumber:
          salesReturns.length > 0
            ? salesReturns[salesReturns.length - 1].creditNoteNumber
            : null,
      },
    ];

    return {
      returnType: GstReturnType.GSTR1,
      business: {
        businessId,
        gstin: ctx.gstin,
        legalName: ctx.legalName,
        tradeName: ctx.tradeName,
        stateCode: ctx.stateCode,
      },
      period: {
        periodKey: period.periodKey,
        financialYear: period.financialYear,
        periodType: period.periodType,
        fromDate: period.fromDate.toISOString(),
        toDate: period.toDate.toISOString(),
      },
      summary: {
        invoiceCount: invoices.length,
        creditNoteCount: salesReturns.length,
        grossOutward: serializeTaxTotals(grossTotals),
        creditNotes: serializeTaxTotals(creditNotesTotals),
        netOutward: serializeTaxTotals(netTotals),
      },
      sections: {
        b2b,
        b2cLarge,
        b2cOthers: {
          summary: b2cOthersSummary,
          invoices: b2cOthersInvoices,
        },
        cdnr,
        cdnur,
        exports: exportsList,
        nilExemptNonGst,
        hsnSummary,
        documentSummary,
      },
      warnings,
    };
  }

  // --- GSTR-3B ---

  async getGstr3b(businessId: string, query: GstReportQuery) {
    const ctx = await this.loadBusinessContext(businessId, query.branchId);
    const period = resolveTaxPeriodRange(
      query.periodKey,
      query.fromDate,
      query.toDate,
      ctx.filingFrequency,
    );

    const branchFilter = ctx.branchId ? { branchId: ctx.branchId } : {};

    const [salesInvoices, salesReturns, purchaseBills, purchaseReturns] =
      await Promise.all([
        this.prisma.salesInvoice.findMany({
          where: {
            businessId,
            status: { not: InvoiceStatus.CANCELLED },
            issuedAt: { gte: period.fromDate, lte: period.toDate },
            ...branchFilter,
          },
          include: {
            customer: {
              select: { id: true, name: true, gstin: true, stateCode: true },
            },
            items: {
              include: {
                product: { select: { cessRate: true } },
              },
            },
          },
        }),
        this.prisma.salesReturn.findMany({
          where: {
            businessId,
            status: SalesReturnStatus.APPROVED,
            cancelledAt: null,
            returnedAt: { gte: period.fromDate, lte: period.toDate },
            ...branchFilter,
          },
          include: {
            customer: {
              select: { id: true, name: true, gstin: true, stateCode: true },
            },
            originalInvoice: {
              select: {
                placeOfSupplyStateCode: true,
                isExport: true,
                gstSupplyCategory: true,
              },
            },
            items: {
              include: {
                product: { select: { cessRate: true } },
              },
            },
          },
        }),
        this.prisma.purchaseBill.findMany({
          where: {
            businessId,
            status: { not: InvoiceStatus.CANCELLED },
            billedAt: { gte: period.fromDate, lte: period.toDate },
            ...branchFilter,
          },
          include: {
            supplier: {
              select: { id: true, name: true, gstin: true, stateCode: true },
            },
            items: {
              include: {
                product: {
                  select: {
                    id: true,
                    name: true,
                    cessRate: true,
                    gstSupplyCategory: true,
                  },
                },
              },
            },
          },
          orderBy: [{ billedAt: 'asc' }, { billNumber: 'asc' }],
        }),
        this.prisma.purchaseReturn.findMany({
          where: {
            businessId,
            status: PurchaseReturnStatus.APPROVED,
            cancelledAt: null,
            returnedAt: { gte: period.fromDate, lte: period.toDate },
            ...branchFilter,
          },
          include: {
            supplier: {
              select: { id: true, name: true, gstin: true, stateCode: true },
            },
            originalBill: {
              select: {
                id: true,
                billNumber: true,
                placeOfSupplyStateCode: true,
                isReverseCharge: true,
                itcEligibility: true,
              },
            },
            items: {
              include: {
                product: { select: { cessRate: true } },
              },
            },
          },
          orderBy: [{ returnedAt: 'asc' }, { debitNoteNumber: 'asc' }],
        }),
      ]);

    // Table 3.1 buckets
    const t31a = emptyTaxTotals(); // Outward taxable (other than zero, nil, exempt)
    const t31b = emptyTaxTotals(); // Zero-rated / export
    const t31c = emptyTaxTotals(); // Nil rated / exempt
    const t31d = emptyTaxTotals(); // Inward reverse charge
    const t31e = emptyTaxTotals(); // Non-GST outward

    // Table 3.2 inter-state supplies to unregistered persons
    const t32UnregisteredMap = new Map<
      string,
      {
        placeOfSupplyStateCode: string;
        taxableValue: Prisma.Decimal;
        igstAmount: Prisma.Decimal;
      }
    >();

    for (const inv of salesInvoices) {
      const pos =
        normalizeStateCode(inv.placeOfSupplyStateCode) ??
        normalizeStateCode(inv.customer.stateCode) ??
        extractStateCodeFromGstin(inv.customer.gstin) ??
        normalizeStateCode(ctx.stateCode);
      const taxType = determineTaxTypeForPos(ctx.stateCode, pos, inv.isExport);
      const totalAmount = roundMoney(inv.totalAmount);
      const totalTax = roundMoney(inv.taxAmount);
      const taxableValue = Prisma.Decimal.max(
        roundMoney(totalAmount.sub(totalTax)),
        ZERO,
      );
      const split = splitTaxByType(totalTax, taxType);
      const cessAmount = this.computeItemsCess(inv.items);
      const delta = {
        taxableValue,
        cgstAmount: split.cgstAmount,
        sgstAmount: split.sgstAmount,
        igstAmount: split.igstAmount,
        cessAmount,
        totalTax,
        totalAmount,
      };

      if (
        inv.isExport ||
        inv.gstSupplyCategory === GstSupplyCategory.ZERO_RATED
      ) {
        addToTaxTotals(t31b, delta);
      } else if (
        inv.gstSupplyCategory === GstSupplyCategory.NIL_RATED ||
        inv.gstSupplyCategory === GstSupplyCategory.EXEMPT
      ) {
        addToTaxTotals(t31c, delta);
      } else if (inv.gstSupplyCategory === GstSupplyCategory.NON_GST) {
        addToTaxTotals(t31e, delta);
      } else {
        addToTaxTotals(t31a, delta);
        if (
          !isValidGstin(inv.customer.gstin) &&
          taxType === 'INTER_STATE' &&
          pos
        ) {
          const existing = t32UnregisteredMap.get(pos) ?? {
            placeOfSupplyStateCode: pos,
            taxableValue: ZERO,
            igstAmount: ZERO,
          };
          existing.taxableValue = roundMoney(
            existing.taxableValue.add(taxableValue),
          );
          existing.igstAmount = roundMoney(
            existing.igstAmount.add(split.igstAmount),
          );
          t32UnregisteredMap.set(pos, existing);
        }
      }
    }

    // Subtract Sales Returns from 3.1(a/b/c/e) and 3.2
    for (const ret of salesReturns) {
      const pos =
        normalizeStateCode(ret.originalInvoice.placeOfSupplyStateCode) ??
        normalizeStateCode(ret.customer.stateCode) ??
        extractStateCodeFromGstin(ret.customer.gstin) ??
        normalizeStateCode(ctx.stateCode);
      const taxType =
        ret.gstType === 'INTER_STATE' ? 'INTER_STATE' : 'INTRA_STATE';
      const totalAmount = roundMoney(ret.totalAmount);
      const totalTax = roundMoney(ret.taxAmount);
      const taxableValue = Prisma.Decimal.max(
        roundMoney(totalAmount.sub(totalTax)),
        ZERO,
      );
      let cgst = roundMoney(ret.cgstAmount);
      let sgst = roundMoney(ret.sgstAmount);
      let igst = roundMoney(ret.igstAmount);
      if (
        totalTax.gt(ZERO) &&
        cgst.eq(ZERO) &&
        sgst.eq(ZERO) &&
        igst.eq(ZERO)
      ) {
        const s = splitTaxByType(totalTax, taxType);
        cgst = s.cgstAmount;
        sgst = s.sgstAmount;
        igst = s.igstAmount;
      }
      const cessAmount = this.computeItemsCess(ret.items);
      const negDelta = {
        taxableValue: taxableValue.neg(),
        cgstAmount: cgst.neg(),
        sgstAmount: sgst.neg(),
        igstAmount: igst.neg(),
        cessAmount: cessAmount.neg(),
        totalTax: totalTax.neg(),
        totalAmount: totalAmount.neg(),
      };

      const origCat = ret.originalInvoice.gstSupplyCategory;
      if (
        ret.originalInvoice.isExport ||
        origCat === GstSupplyCategory.ZERO_RATED
      ) {
        addToTaxTotals(t31b, negDelta);
      } else if (
        origCat === GstSupplyCategory.NIL_RATED ||
        origCat === GstSupplyCategory.EXEMPT
      ) {
        addToTaxTotals(t31c, negDelta);
      } else if (origCat === GstSupplyCategory.NON_GST) {
        addToTaxTotals(t31e, negDelta);
      } else {
        addToTaxTotals(t31a, negDelta);
        if (
          !isValidGstin(ret.customer.gstin) &&
          taxType === 'INTER_STATE' &&
          pos
        ) {
          const existing = t32UnregisteredMap.get(pos) ?? {
            placeOfSupplyStateCode: pos,
            taxableValue: ZERO,
            igstAmount: ZERO,
          };
          existing.taxableValue = roundMoney(
            existing.taxableValue.sub(taxableValue),
          );
          existing.igstAmount = roundMoney(existing.igstAmount.sub(igst));
          t32UnregisteredMap.set(pos, existing);
        }
      }
    }

    // Table 4 ITC & Table 5 Inward Nil/Exempt/Non-GST & Table 3.1(d) Reverse Charge
    const itcReverseCharge = emptyTaxTotals(); // 4(A)(3)
    const itcAllOther = emptyTaxTotals(); // 4(A)(5)
    const itcReversed = emptyTaxTotals(); // 4(B)
    const itcIneligible = emptyTaxTotals(); // 4(D)
    const ineligibleItems: Array<Record<string, unknown>> = [];

    let inwardExemptNilInterState = ZERO;
    let inwardExemptNilIntraState = ZERO;
    let inwardNonGstInterState = ZERO;
    let inwardNonGstIntraState = ZERO;

    for (const bill of purchaseBills) {
      const pos =
        normalizeStateCode(bill.placeOfSupplyStateCode) ??
        normalizeStateCode(bill.supplier.stateCode) ??
        extractStateCodeFromGstin(bill.supplier.gstin) ??
        normalizeStateCode(ctx.stateCode);
      const taxType = determineTaxTypeForPos(ctx.stateCode, pos, false);
      const totalAmount = roundMoney(bill.totalAmount);
      const totalTax = roundMoney(bill.taxAmount);
      const taxableValue = Prisma.Decimal.max(
        roundMoney(totalAmount.sub(totalTax)),
        ZERO,
      );
      const split = splitTaxByType(totalTax, taxType);
      const cessAmount = this.computeItemsCess(bill.items);

      const billDelta = {
        taxableValue,
        cgstAmount: split.cgstAmount,
        sgstAmount: split.sgstAmount,
        igstAmount: split.igstAmount,
        cessAmount,
        totalTax,
        totalAmount,
      };

      if (bill.isReverseCharge) {
        addToTaxTotals(t31d, billDelta);
      }

      if (bill.itcEligibility === ItcEligibilityStatus.ELIGIBLE) {
        if (bill.isReverseCharge) {
          addToTaxTotals(itcReverseCharge, billDelta);
        } else {
          addToTaxTotals(itcAllOther, billDelta);
        }
      } else if (bill.itcEligibility === ItcEligibilityStatus.REVERSED) {
        addToTaxTotals(itcReversed, billDelta);
      } else if (bill.itcEligibility === ItcEligibilityStatus.INELIGIBLE) {
        addToTaxTotals(itcIneligible, billDelta);
        ineligibleItems.push({
          billId: bill.id,
          billNumber: bill.billNumber,
          supplierInvoiceNumber: bill.supplierInvoiceNumber,
          supplierName: bill.supplier.name,
          reason: bill.itcIneligibleReason ?? 'Marked ineligible',
          igstAmount: formatMoney(split.igstAmount),
          cgstAmount: formatMoney(split.cgstAmount),
          sgstAmount: formatMoney(split.sgstAmount),
          cessAmount: formatMoney(cessAmount),
          totalTax: formatMoney(totalTax),
        });
      }

      // Table 5 inward exempt / nil / non-GST
      for (const item of bill.items) {
        const cat = item.product.gstSupplyCategory;
        if (
          cat === GstSupplyCategory.EXEMPT ||
          cat === GstSupplyCategory.NIL_RATED
        ) {
          const itemTaxable = Prisma.Decimal.max(
            roundMoney(toDecimal(item.lineTotal).sub(item.taxAmount)),
            ZERO,
          );
          if (taxType === 'INTER_STATE') {
            inwardExemptNilInterState = roundMoney(
              inwardExemptNilInterState.add(itemTaxable),
            );
          } else {
            inwardExemptNilIntraState = roundMoney(
              inwardExemptNilIntraState.add(itemTaxable),
            );
          }
        } else if (cat === GstSupplyCategory.NON_GST) {
          const itemTaxable = Prisma.Decimal.max(
            roundMoney(toDecimal(item.lineTotal).sub(item.taxAmount)),
            ZERO,
          );
          if (taxType === 'INTER_STATE') {
            inwardNonGstInterState = roundMoney(
              inwardNonGstInterState.add(itemTaxable),
            );
          } else {
            inwardNonGstIntraState = roundMoney(
              inwardNonGstIntraState.add(itemTaxable),
            );
          }
        }
      }
    }

    // Purchase Returns -> ITC Reversal in 4(B) (and reduce 3.1(d) if reverse charge)
    for (const pr of purchaseReturns) {
      const taxType =
        pr.gstType === 'INTER_STATE' ? 'INTER_STATE' : 'INTRA_STATE';
      const totalAmount = roundMoney(pr.totalAmount);
      const totalTax = roundMoney(pr.taxAmount);
      const taxableValue = Prisma.Decimal.max(
        roundMoney(totalAmount.sub(totalTax)),
        ZERO,
      );
      let cgst = roundMoney(pr.cgstAmount);
      let sgst = roundMoney(pr.sgstAmount);
      let igst = roundMoney(pr.igstAmount);
      if (
        totalTax.gt(ZERO) &&
        cgst.eq(ZERO) &&
        sgst.eq(ZERO) &&
        igst.eq(ZERO)
      ) {
        const s = splitTaxByType(totalTax, taxType);
        cgst = s.cgstAmount;
        sgst = s.sgstAmount;
        igst = s.igstAmount;
      }
      const cessAmount = this.computeItemsCess(pr.items);
      const prDelta = {
        taxableValue,
        cgstAmount: cgst,
        sgstAmount: sgst,
        igstAmount: igst,
        cessAmount,
        totalTax,
        totalAmount,
      };

      if (pr.originalBill.isReverseCharge) {
        addToTaxTotals(t31d, {
          taxableValue: taxableValue.neg(),
          cgstAmount: cgst.neg(),
          sgstAmount: sgst.neg(),
          igstAmount: igst.neg(),
          cessAmount: cessAmount.neg(),
          totalTax: totalTax.neg(),
          totalAmount: totalAmount.neg(),
        });
      }

      if (pr.originalBill.itcEligibility === ItcEligibilityStatus.ELIGIBLE) {
        addToTaxTotals(itcReversed, prDelta);
      }
    }

    const totalItcAvailable: TaxSummaryTotals = {
      taxableValue: roundMoney(
        itcReverseCharge.taxableValue.add(itcAllOther.taxableValue),
      ),
      cgstAmount: roundMoney(
        itcReverseCharge.cgstAmount.add(itcAllOther.cgstAmount),
      ),
      sgstAmount: roundMoney(
        itcReverseCharge.sgstAmount.add(itcAllOther.sgstAmount),
      ),
      igstAmount: roundMoney(
        itcReverseCharge.igstAmount.add(itcAllOther.igstAmount),
      ),
      cessAmount: roundMoney(
        itcReverseCharge.cessAmount.add(itcAllOther.cessAmount),
      ),
      totalTax: roundMoney(itcReverseCharge.totalTax.add(itcAllOther.totalTax)),
      totalAmount: roundMoney(
        itcReverseCharge.totalAmount.add(itcAllOther.totalAmount),
      ),
    };

    const netItcAvailable = {
      igstAmount: Prisma.Decimal.max(
        roundMoney(totalItcAvailable.igstAmount.sub(itcReversed.igstAmount)),
        ZERO,
      ),
      cgstAmount: Prisma.Decimal.max(
        roundMoney(totalItcAvailable.cgstAmount.sub(itcReversed.cgstAmount)),
        ZERO,
      ),
      sgstAmount: Prisma.Decimal.max(
        roundMoney(totalItcAvailable.sgstAmount.sub(itcReversed.sgstAmount)),
        ZERO,
      ),
      cessAmount: Prisma.Decimal.max(
        roundMoney(totalItcAvailable.cessAmount.sub(itcReversed.cessAmount)),
        ZERO,
      ),
    };

    const totalOutputLiability = {
      igst: roundMoney(
        t31a.igstAmount.add(t31b.igstAmount).add(t31d.igstAmount),
      ),
      cgst: roundMoney(
        t31a.cgstAmount.add(t31b.cgstAmount).add(t31d.cgstAmount),
      ),
      sgst: roundMoney(
        t31a.sgstAmount.add(t31b.sgstAmount).add(t31d.sgstAmount),
      ),
      cess: roundMoney(
        t31a.cessAmount.add(t31b.cessAmount).add(t31d.cessAmount),
      ),
    };

    const taxPayment = computeItcUtilisation(totalOutputLiability, {
      igst: netItcAvailable.igstAmount,
      cgst: netItcAvailable.cgstAmount,
      sgst: netItcAvailable.sgstAmount,
      cess: netItcAvailable.cessAmount,
    });

    const table32 = Array.from(t32UnregisteredMap.values())
      .sort((a, b) =>
        a.placeOfSupplyStateCode.localeCompare(b.placeOfSupplyStateCode),
      )
      .map((row) => ({
        placeOfSupplyStateCode: row.placeOfSupplyStateCode,
        taxableValue: formatMoney(row.taxableValue),
        igstAmount: formatMoney(row.igstAmount),
      }));

    return {
      returnType: GstReturnType.GSTR3B,
      business: {
        businessId,
        gstin: ctx.gstin,
        legalName: ctx.legalName,
        tradeName: ctx.tradeName,
        stateCode: ctx.stateCode,
      },
      period: {
        periodKey: period.periodKey,
        financialYear: period.financialYear,
        periodType: period.periodType,
        fromDate: period.fromDate.toISOString(),
        toDate: period.toDate.toISOString(),
      },
      table3_1: {
        outwardTaxable: serializeTaxTotals(t31a),
        outwardZeroRated: serializeTaxTotals(t31b),
        outwardNilExempt: serializeTaxTotals(t31c),
        inwardReverseCharge: serializeTaxTotals(t31d),
        nonGstOutward: serializeTaxTotals(t31e),
      },
      table3_1_1: {
        section9_5_ecommerceOperator: serializeTaxTotals(emptyTaxTotals()),
        section9_5_registeredSupplier: serializeTaxTotals(emptyTaxTotals()),
      },
      table3_2: {
        unregisteredInterState: table32,
      },
      table4: {
        itcAvailable: {
          inwardReverseCharge: serializeTaxTotals(itcReverseCharge),
          allOtherItc: serializeTaxTotals(itcAllOther),
          total: serializeTaxTotals(totalItcAvailable),
        },
        itcReversed: serializeTaxTotals(itcReversed),
        netItcAvailable: {
          igstAmount: formatMoney(netItcAvailable.igstAmount),
          cgstAmount: formatMoney(netItcAvailable.cgstAmount),
          sgstAmount: formatMoney(netItcAvailable.sgstAmount),
          cessAmount: formatMoney(netItcAvailable.cessAmount),
          totalTax: formatMoney(
            netItcAvailable.igstAmount
              .add(netItcAvailable.cgstAmount)
              .add(netItcAvailable.sgstAmount)
              .add(netItcAvailable.cessAmount),
          ),
        },
        ineligibleItc: {
          summary: serializeTaxTotals(itcIneligible),
          items: ineligibleItems,
        },
      },
      table5: {
        exemptNilRated: {
          interState: formatMoney(inwardExemptNilInterState),
          intraState: formatMoney(inwardExemptNilIntraState),
          total: formatMoney(
            inwardExemptNilInterState.add(inwardExemptNilIntraState),
          ),
        },
        nonGst: {
          interState: formatMoney(inwardNonGstInterState),
          intraState: formatMoney(inwardNonGstIntraState),
          total: formatMoney(inwardNonGstInterState.add(inwardNonGstIntraState)),
        },
      },
      table6: {
        liability: {
          igst: formatMoney(taxPayment.liability.igst),
          cgst: formatMoney(taxPayment.liability.cgst),
          sgst: formatMoney(taxPayment.liability.sgst),
          cess: formatMoney(taxPayment.liability.cess),
          total: formatMoney(taxPayment.liability.total),
        },
        availableItc: {
          igst: formatMoney(taxPayment.availableItc.igst),
          cgst: formatMoney(taxPayment.availableItc.cgst),
          sgst: formatMoney(taxPayment.availableItc.sgst),
          cess: formatMoney(taxPayment.availableItc.cess),
          total: formatMoney(taxPayment.availableItc.total),
        },
        itcUtilised: {
          igstFromIgst: formatMoney(taxPayment.itcUtilised.igstFromIgst),
          cgstFromIgst: formatMoney(taxPayment.itcUtilised.cgstFromIgst),
          sgstFromIgst: formatMoney(taxPayment.itcUtilised.sgstFromIgst),
          cgstFromCgst: formatMoney(taxPayment.itcUtilised.cgstFromCgst),
          igstFromCgst: formatMoney(taxPayment.itcUtilised.igstFromCgst),
          sgstFromSgst: formatMoney(taxPayment.itcUtilised.sgstFromSgst),
          igstFromSgst: formatMoney(taxPayment.itcUtilised.igstFromSgst),
          cessFromCess: formatMoney(taxPayment.itcUtilised.cessFromCess),
          byHead: {
            igst: formatMoney(taxPayment.itcUtilised.byHead.igst),
            cgst: formatMoney(taxPayment.itcUtilised.byHead.cgst),
            sgst: formatMoney(taxPayment.itcUtilised.byHead.sgst),
            cess: formatMoney(taxPayment.itcUtilised.byHead.cess),
            total: formatMoney(taxPayment.itcUtilised.byHead.total),
          },
        },
        cashPayable: {
          igst: formatMoney(taxPayment.cashPayable.igst),
          cgst: formatMoney(taxPayment.cashPayable.cgst),
          sgst: formatMoney(taxPayment.cashPayable.sgst),
          cess: formatMoney(taxPayment.cashPayable.cess),
          total: formatMoney(taxPayment.cashPayable.total),
        },
        closingItcBalance: {
          igst: formatMoney(taxPayment.closingItcBalance.igst),
          cgst: formatMoney(taxPayment.closingItcBalance.cgst),
          sgst: formatMoney(taxPayment.closingItcBalance.sgst),
          cess: formatMoney(taxPayment.closingItcBalance.cess),
          total: formatMoney(taxPayment.closingItcBalance.total),
        },
      },
    };
  }

  // --- Exports (XLSX & CSV) ---

  async exportGstr1(businessId: string, query: GstExportQuery) {
    const report = await this.getGstr1(businessId, query);
    const safePeriod = report.period.periodKey.replace(/[^A-Za-z0-9_-]/g, '_');

    const summaryHeaders = ['Metric', 'Taxable Value', 'CGST', 'SGST', 'IGST', 'Cess', 'Total Tax', 'Total Amount'];
    const summaryRows = [
      [
        'Gross Outward Supplies',
        Number(report.summary.grossOutward.taxableValue),
        Number(report.summary.grossOutward.cgstAmount),
        Number(report.summary.grossOutward.sgstAmount),
        Number(report.summary.grossOutward.igstAmount),
        Number(report.summary.grossOutward.cessAmount),
        Number(report.summary.grossOutward.totalTax),
        Number(report.summary.grossOutward.totalAmount),
      ],
      [
        'Credit Notes (Sales Returns)',
        Number(report.summary.creditNotes.taxableValue),
        Number(report.summary.creditNotes.cgstAmount),
        Number(report.summary.creditNotes.sgstAmount),
        Number(report.summary.creditNotes.igstAmount),
        Number(report.summary.creditNotes.cessAmount),
        Number(report.summary.creditNotes.totalTax),
        Number(report.summary.creditNotes.totalAmount),
      ],
      [
        'Net Outward Supplies',
        Number(report.summary.netOutward.taxableValue),
        Number(report.summary.netOutward.cgstAmount),
        Number(report.summary.netOutward.sgstAmount),
        Number(report.summary.netOutward.igstAmount),
        Number(report.summary.netOutward.cessAmount),
        Number(report.summary.netOutward.totalTax),
        Number(report.summary.netOutward.totalAmount),
      ],
    ];

    const invHeaders = [
      'Invoice Number',
      'Date',
      'Customer Name',
      'Customer GSTIN',
      'Place of Supply',
      'Reverse Charge',
      'Taxable Value',
      'CGST',
      'SGST',
      'IGST',
      'Cess',
      'Total Amount',
    ];
    const mapInvRow = (r: Record<string, unknown>) => [
      String(r.invoiceNumber ?? ''),
      String(r.issuedAt ?? '').slice(0, 10),
      String(r.customerName ?? ''),
      String(r.customerGstin ?? ''),
      String(r.placeOfSupplyStateCode ?? ''),
      r.isReverseCharge ? 'Y' : 'N',
      Number(r.taxableValue ?? 0),
      Number(r.cgstAmount ?? 0),
      Number(r.sgstAmount ?? 0),
      Number(r.igstAmount ?? 0),
      Number(r.cessAmount ?? 0),
      Number(r.totalAmount ?? 0),
    ];

    const noteHeaders = [
      'Credit Note Number',
      'Date',
      'Original Invoice',
      'Customer Name',
      'Customer GSTIN',
      'Place of Supply',
      'Taxable Value',
      'CGST',
      'SGST',
      'IGST',
      'Total Amount',
    ];
    const mapNoteRow = (r: Record<string, unknown>) => [
      String(r.creditNoteNumber ?? ''),
      String(r.returnedAt ?? '').slice(0, 10),
      String(r.originalInvoiceNumber ?? ''),
      String(r.customerName ?? ''),
      String(r.customerGstin ?? ''),
      String(r.placeOfSupplyStateCode ?? ''),
      Number(r.taxableValue ?? 0),
      Number(r.cgstAmount ?? 0),
      Number(r.sgstAmount ?? 0),
      Number(r.igstAmount ?? 0),
      Number(r.totalAmount ?? 0),
    ];

    const hsnHeaders = [
      'HSN Code',
      'Description',
      'UQC',
      'Tax Rate (%)',
      'Total Quantity',
      'Taxable Value',
      'CGST',
      'SGST',
      'IGST',
      'Cess',
      'Total Value',
    ];
    const hsnRows = report.sections.hsnSummary.map((h) => [
      h.hsnCode,
      h.description,
      h.uqc,
      Number(h.taxRate),
      Number(h.totalQuantity),
      Number(h.taxableValue),
      Number(h.cgstAmount),
      Number(h.sgstAmount),
      Number(h.igstAmount),
      Number(h.cessAmount),
      Number(h.totalValue),
    ]);

    const docHeaders = [
      'Document Type',
      'Total Issued',
      'Cancelled',
      'Net Issued',
      'From Number',
      'To Number',
    ];
    const docRows = report.sections.documentSummary.map((d) => [
      d.documentType,
      d.totalIssued,
      d.cancelled,
      d.netIssued,
      d.fromNumber ?? '',
      d.toNumber ?? '',
    ]);

    if (query.format === 'csv') {
      const sections: CsvSectionData[] = [
        { title: 'GSTR-1 Summary', headers: summaryHeaders, rows: summaryRows },
        {
          title: 'B2B Invoices',
          headers: invHeaders,
          rows: report.sections.b2b.map(mapInvRow),
        },
        {
          title: 'B2C Large Invoices',
          headers: invHeaders,
          rows: report.sections.b2cLarge.map(mapInvRow),
        },
        {
          title: 'B2C Others Invoices',
          headers: invHeaders,
          rows: report.sections.b2cOthers.invoices.map(mapInvRow),
        },
        {
          title: 'CDNR (Registered Credit Notes)',
          headers: noteHeaders,
          rows: report.sections.cdnr.map(mapNoteRow),
        },
        {
          title: 'CDNUR (Unregistered Credit Notes)',
          headers: noteHeaders,
          rows: report.sections.cdnur.map(mapNoteRow),
        },
        { title: 'HSN Summary', headers: hsnHeaders, rows: hsnRows },
        { title: 'Document Summary', headers: docHeaders, rows: docRows },
      ];
      return {
        buffer: buildMultiSectionCsvBuffer(sections),
        filename: `gstr1-${safePeriod}.csv`,
        contentType: 'text/csv; charset=utf-8',
      };
    }

    const sheets: XlsxSheetData[] = [
      { name: 'Summary', headers: summaryHeaders, rows: summaryRows },
      { name: 'B2B', headers: invHeaders, rows: report.sections.b2b.map(mapInvRow) },
      {
        name: 'B2C_Large',
        headers: invHeaders,
        rows: report.sections.b2cLarge.map(mapInvRow),
      },
      {
        name: 'B2C_Others',
        headers: invHeaders,
        rows: report.sections.b2cOthers.invoices.map(mapInvRow),
      },
      { name: 'CDNR', headers: noteHeaders, rows: report.sections.cdnr.map(mapNoteRow) },
      {
        name: 'CDNUR',
        headers: noteHeaders,
        rows: report.sections.cdnur.map(mapNoteRow),
      },
      {
        name: 'Exports',
        headers: invHeaders,
        rows: report.sections.exports.map(mapInvRow),
      },
      { name: 'HSN_Summary', headers: hsnHeaders, rows: hsnRows },
      { name: 'Documents', headers: docHeaders, rows: docRows },
    ];

    return {
      buffer: buildXlsxBuffer(sheets),
      filename: `gstr1-${safePeriod}.xlsx`,
      contentType:
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
  }

  async exportGstr3b(businessId: string, query: GstExportQuery) {
    const report = await this.getGstr3b(businessId, query);
    const safePeriod = report.period.periodKey.replace(/[^A-Za-z0-9_-]/g, '_');

    const t31Headers = [
      'Nature of Supplies',
      'Taxable Value',
      'IGST',
      'CGST',
      'SGST',
      'Cess',
    ];
    const t31Rows = [
      [
        '3.1(a) Outward taxable supplies (other than zero/nil/exempt)',
        Number(report.table3_1.outwardTaxable.taxableValue),
        Number(report.table3_1.outwardTaxable.igstAmount),
        Number(report.table3_1.outwardTaxable.cgstAmount),
        Number(report.table3_1.outwardTaxable.sgstAmount),
        Number(report.table3_1.outwardTaxable.cessAmount),
      ],
      [
        '3.1(b) Outward taxable supplies (zero rated)',
        Number(report.table3_1.outwardZeroRated.taxableValue),
        Number(report.table3_1.outwardZeroRated.igstAmount),
        Number(report.table3_1.outwardZeroRated.cgstAmount),
        Number(report.table3_1.outwardZeroRated.sgstAmount),
        Number(report.table3_1.outwardZeroRated.cessAmount),
      ],
      [
        '3.1(c) Other outward supplies (Nil rated, exempted)',
        Number(report.table3_1.outwardNilExempt.taxableValue),
        Number(report.table3_1.outwardNilExempt.igstAmount),
        Number(report.table3_1.outwardNilExempt.cgstAmount),
        Number(report.table3_1.outwardNilExempt.sgstAmount),
        Number(report.table3_1.outwardNilExempt.cessAmount),
      ],
      [
        '3.1(d) Inward supplies (liable to reverse charge)',
        Number(report.table3_1.inwardReverseCharge.taxableValue),
        Number(report.table3_1.inwardReverseCharge.igstAmount),
        Number(report.table3_1.inwardReverseCharge.cgstAmount),
        Number(report.table3_1.inwardReverseCharge.sgstAmount),
        Number(report.table3_1.inwardReverseCharge.cessAmount),
      ],
      [
        '3.1(e) Non-GST outward supplies',
        Number(report.table3_1.nonGstOutward.taxableValue),
        Number(report.table3_1.nonGstOutward.igstAmount),
        Number(report.table3_1.nonGstOutward.cgstAmount),
        Number(report.table3_1.nonGstOutward.sgstAmount),
        Number(report.table3_1.nonGstOutward.cessAmount),
      ],
    ];

    const t4Headers = ['Details', 'IGST', 'CGST', 'SGST', 'Cess', 'Total'];
    const t4Rows = [
      [
        '4(A)(3) Inward supplies liable to reverse charge',
        Number(report.table4.itcAvailable.inwardReverseCharge.igstAmount),
        Number(report.table4.itcAvailable.inwardReverseCharge.cgstAmount),
        Number(report.table4.itcAvailable.inwardReverseCharge.sgstAmount),
        Number(report.table4.itcAvailable.inwardReverseCharge.cessAmount),
        Number(report.table4.itcAvailable.inwardReverseCharge.totalTax),
      ],
      [
        '4(A)(5) All other ITC',
        Number(report.table4.itcAvailable.allOtherItc.igstAmount),
        Number(report.table4.itcAvailable.allOtherItc.cgstAmount),
        Number(report.table4.itcAvailable.allOtherItc.sgstAmount),
        Number(report.table4.itcAvailable.allOtherItc.cessAmount),
        Number(report.table4.itcAvailable.allOtherItc.totalTax),
      ],
      [
        '4(B) ITC Reversed',
        Number(report.table4.itcReversed.igstAmount),
        Number(report.table4.itcReversed.cgstAmount),
        Number(report.table4.itcReversed.sgstAmount),
        Number(report.table4.itcReversed.cessAmount),
        Number(report.table4.itcReversed.totalTax),
      ],
      [
        '4(C) Net ITC Available',
        Number(report.table4.netItcAvailable.igstAmount),
        Number(report.table4.netItcAvailable.cgstAmount),
        Number(report.table4.netItcAvailable.sgstAmount),
        Number(report.table4.netItcAvailable.cessAmount),
        Number(report.table4.netItcAvailable.totalTax),
      ],
      [
        '4(D) Ineligible ITC',
        Number(report.table4.ineligibleItc.summary.igstAmount),
        Number(report.table4.ineligibleItc.summary.cgstAmount),
        Number(report.table4.ineligibleItc.summary.sgstAmount),
        Number(report.table4.ineligibleItc.summary.cessAmount),
        Number(report.table4.ineligibleItc.summary.totalTax),
      ],
    ];

    const t6Headers = ['Tax Head', 'Tax Liability', 'ITC Utilised', 'Cash Payable', 'Closing ITC'];
    const t6Rows = [
      [
        'IGST',
        Number(report.table6.liability.igst),
        Number(report.table6.itcUtilised.byHead.igst),
        Number(report.table6.cashPayable.igst),
        Number(report.table6.closingItcBalance.igst),
      ],
      [
        'CGST',
        Number(report.table6.liability.cgst),
        Number(report.table6.itcUtilised.byHead.cgst),
        Number(report.table6.cashPayable.cgst),
        Number(report.table6.closingItcBalance.cgst),
      ],
      [
        'SGST',
        Number(report.table6.liability.sgst),
        Number(report.table6.itcUtilised.byHead.sgst),
        Number(report.table6.cashPayable.sgst),
        Number(report.table6.closingItcBalance.sgst),
      ],
      [
        'CESS',
        Number(report.table6.liability.cess),
        Number(report.table6.itcUtilised.byHead.cess),
        Number(report.table6.cashPayable.cess),
        Number(report.table6.closingItcBalance.cess),
      ],
      [
        'TOTAL',
        Number(report.table6.liability.total),
        Number(report.table6.itcUtilised.byHead.total),
        Number(report.table6.cashPayable.total),
        Number(report.table6.closingItcBalance.total),
      ],
    ];

    if (query.format === 'csv') {
      const sections: CsvSectionData[] = [
        { title: 'Table 3.1 Outward & Reverse Charge', headers: t31Headers, rows: t31Rows },
        { title: 'Table 4 Eligible ITC', headers: t4Headers, rows: t4Rows },
        { title: 'Table 6 Payment of Tax', headers: t6Headers, rows: t6Rows },
      ];
      return {
        buffer: buildMultiSectionCsvBuffer(sections),
        filename: `gstr3b-${safePeriod}.csv`,
        contentType: 'text/csv; charset=utf-8',
      };
    }

    const sheets: XlsxSheetData[] = [
      { name: 'Table_3_1', headers: t31Headers, rows: t31Rows },
      { name: 'Table_4_ITC', headers: t4Headers, rows: t4Rows },
      { name: 'Table_6_Payment', headers: t6Headers, rows: t6Rows },
    ];

    return {
      buffer: buildXlsxBuffer(sheets),
      filename: `gstr3b-${safePeriod}.xlsx`,
      contentType:
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
  }

  // --- Reconciliation ---

  async getReconciliation(businessId: string, query: GstReportQuery) {
    const ctx = await this.loadBusinessContext(businessId, query.branchId);
    const period = resolveTaxPeriodRange(
      query.periodKey,
      query.fromDate,
      query.toDate,
      ctx.filingFrequency,
    );

    const [gstr1, gstr3b] = await Promise.all([
      this.getGstr1(businessId, query),
      this.getGstr3b(businessId, query),
    ]);

    const branchFilter = ctx.branchId ? { branchId: ctx.branchId } : {};

    const [salesAgg, salesReturnAgg, purchaseBills, purchaseReturns, ledgerLines] =
      await Promise.all([
        this.prisma.salesInvoice.aggregate({
          where: {
            businessId,
            status: { not: InvoiceStatus.CANCELLED },
            issuedAt: { gte: period.fromDate, lte: period.toDate },
            ...branchFilter,
          },
          _sum: { totalAmount: true, taxAmount: true },
          _count: { _all: true },
        }),
        this.prisma.salesReturn.aggregate({
          where: {
            businessId,
            status: SalesReturnStatus.APPROVED,
            cancelledAt: null,
            returnedAt: { gte: period.fromDate, lte: period.toDate },
            ...branchFilter,
          },
          _sum: { totalAmount: true, taxAmount: true },
          _count: { _all: true },
        }),
        this.prisma.purchaseBill.findMany({
          where: {
            businessId,
            status: { not: InvoiceStatus.CANCELLED },
            billedAt: { gte: period.fromDate, lte: period.toDate },
            ...branchFilter,
          },
          select: {
            taxAmount: true,
            itcEligibility: true,
          },
        }),
        this.prisma.purchaseReturn.findMany({
          where: {
            businessId,
            status: PurchaseReturnStatus.APPROVED,
            cancelledAt: null,
            returnedAt: { gte: period.fromDate, lte: period.toDate },
            ...branchFilter,
          },
          select: {
            taxAmount: true,
            originalBill: { select: { itcEligibility: true } },
          },
        }),
        this.prisma.journalEntryLine.findMany({
          where: {
            businessId,
            account: {
              systemCode: {
                in: [
                  'OUTPUT_CGST',
                  'OUTPUT_SGST',
                  'OUTPUT_IGST',
                  'INPUT_CGST',
                  'INPUT_SGST',
                  'INPUT_IGST',
                ],
              },
            },
            journalEntry: {
              businessId,
              status: JournalStatus.POSTED,
              entryDate: { gte: period.fromDate, lte: period.toDate },
              ...(ctx.branchId ? { branchId: ctx.branchId } : {}),
            },
          },
          select: {
            debit: true,
            credit: true,
            account: {
              select: {
                systemCode: true,
                name: true,
                code: true,
              },
            },
          },
        }),
      ]);

    // 1. GSTR-1 vs GSTR-3B Outward Supplies
    const gstr1OutwardTaxable = toDecimal(gstr1.summary.netOutward.taxableValue);
    const gstr1OutwardCgst = toDecimal(gstr1.summary.netOutward.cgstAmount);
    const gstr1OutwardSgst = toDecimal(gstr1.summary.netOutward.sgstAmount);
    const gstr1OutwardIgst = toDecimal(gstr1.summary.netOutward.igstAmount);
    const gstr1OutwardTax = toDecimal(gstr1.summary.netOutward.totalTax);

    const gstr3bOutwardTaxable = roundMoney(
      toDecimal(gstr3b.table3_1.outwardTaxable.taxableValue)
        .add(gstr3b.table3_1.outwardZeroRated.taxableValue)
        .add(gstr3b.table3_1.outwardNilExempt.taxableValue)
        .add(gstr3b.table3_1.nonGstOutward.taxableValue),
    );
    const gstr3bOutwardCgst = roundMoney(
      toDecimal(gstr3b.table3_1.outwardTaxable.cgstAmount).add(
        gstr3b.table3_1.outwardZeroRated.cgstAmount,
      ),
    );
    const gstr3bOutwardSgst = roundMoney(
      toDecimal(gstr3b.table3_1.outwardTaxable.sgstAmount).add(
        gstr3b.table3_1.outwardZeroRated.sgstAmount,
      ),
    );
    const gstr3bOutwardIgst = roundMoney(
      toDecimal(gstr3b.table3_1.outwardTaxable.igstAmount).add(
        gstr3b.table3_1.outwardZeroRated.igstAmount,
      ),
    );
    const gstr3bOutwardTax = roundMoney(
      gstr3bOutwardCgst.add(gstr3bOutwardSgst).add(gstr3bOutwardIgst),
    );

    const outwardTaxableVariance = roundMoney(
      gstr1OutwardTaxable.sub(gstr3bOutwardTaxable),
    );
    const outwardTaxVariance = roundMoney(gstr1OutwardTax.sub(gstr3bOutwardTax));

    // 2. GSTR-1 vs Source Sales Documents
    const sourceSalesTotal = roundMoney(salesAgg._sum.totalAmount ?? 0);
    const sourceSalesTax = roundMoney(salesAgg._sum.taxAmount ?? 0);
    const sourceSalesTaxable = Prisma.Decimal.max(
      roundMoney(sourceSalesTotal.sub(sourceSalesTax)),
      ZERO,
    );
    const sourceReturnsTotal = roundMoney(salesReturnAgg._sum.totalAmount ?? 0);
    const sourceReturnsTax = roundMoney(salesReturnAgg._sum.taxAmount ?? 0);
    const sourceReturnsTaxable = Prisma.Decimal.max(
      roundMoney(sourceReturnsTotal.sub(sourceReturnsTax)),
      ZERO,
    );
    const sourceNetTaxable = roundMoney(
      sourceSalesTaxable.sub(sourceReturnsTaxable),
    );
    const sourceNetTax = roundMoney(sourceSalesTax.sub(sourceReturnsTax));

    // 3. GSTR-3B ITC vs Source Purchases/Returns
    let sourceEligibleTax = ZERO;
    let sourceIneligibleTax = ZERO;
    let sourceReversedTax = ZERO;
    for (const pb of purchaseBills) {
      const t = roundMoney(pb.taxAmount);
      if (pb.itcEligibility === ItcEligibilityStatus.ELIGIBLE) {
        sourceEligibleTax = roundMoney(sourceEligibleTax.add(t));
      } else if (pb.itcEligibility === ItcEligibilityStatus.INELIGIBLE) {
        sourceIneligibleTax = roundMoney(sourceIneligibleTax.add(t));
      } else {
        sourceReversedTax = roundMoney(sourceReversedTax.add(t));
      }
    }
    let sourcePurchaseReturnEligibleTax = ZERO;
    for (const pr of purchaseReturns) {
      if (pr.originalBill.itcEligibility === ItcEligibilityStatus.ELIGIBLE) {
        sourcePurchaseReturnEligibleTax = roundMoney(
          sourcePurchaseReturnEligibleTax.add(pr.taxAmount),
        );
      }
    }
    const sourceNetItc = Prisma.Decimal.max(
      roundMoney(
        sourceEligibleTax
          .sub(sourceReversedTax)
          .sub(sourcePurchaseReturnEligibleTax),
      ),
      ZERO,
    );
    const gstr3bNetItc = toDecimal(gstr3b.table4.netItcAvailable.totalTax);

    // 4. Accounting Ledger (M19) GST comparison
    const ledgerByCode: Record<string, Prisma.Decimal> = {
      OUTPUT_CGST: ZERO,
      OUTPUT_SGST: ZERO,
      OUTPUT_IGST: ZERO,
      INPUT_CGST: ZERO,
      INPUT_SGST: ZERO,
      INPUT_IGST: ZERO,
    };

    for (const line of ledgerLines) {
      const code = line.account.systemCode;
      if (!code || !(code in ledgerByCode)) continue;
      const isOutput = code.startsWith('OUTPUT_');
      const net = isOutput
        ? roundMoney(toDecimal(line.credit).sub(line.debit))
        : roundMoney(toDecimal(line.debit).sub(line.credit));
      ledgerByCode[code] = roundMoney(ledgerByCode[code].add(net));
    }

    const gstr3bOutputCgst = toDecimal(gstr3b.table6.liability.cgst);
    const gstr3bOutputSgst = toDecimal(gstr3b.table6.liability.sgst);
    const gstr3bOutputIgst = toDecimal(gstr3b.table6.liability.igst);

    const gstr3bInputCgst = toDecimal(gstr3b.table4.netItcAvailable.cgstAmount);
    const gstr3bInputSgst = toDecimal(gstr3b.table4.netItcAvailable.sgstAmount);
    const gstr3bInputIgst = toDecimal(gstr3b.table4.netItcAvailable.igstAmount);

    const ledgerComparison = [
      {
        systemCode: 'OUTPUT_CGST',
        gstr3bAmount: formatMoney(gstr3bOutputCgst),
        ledgerAmount: formatMoney(ledgerByCode.OUTPUT_CGST),
        variance: formatMoney(gstr3bOutputCgst.sub(ledgerByCode.OUTPUT_CGST)),
        isMatched: gstr3bOutputCgst.eq(ledgerByCode.OUTPUT_CGST),
      },
      {
        systemCode: 'OUTPUT_SGST',
        gstr3bAmount: formatMoney(gstr3bOutputSgst),
        ledgerAmount: formatMoney(ledgerByCode.OUTPUT_SGST),
        variance: formatMoney(gstr3bOutputSgst.sub(ledgerByCode.OUTPUT_SGST)),
        isMatched: gstr3bOutputSgst.eq(ledgerByCode.OUTPUT_SGST),
      },
      {
        systemCode: 'OUTPUT_IGST',
        gstr3bAmount: formatMoney(gstr3bOutputIgst),
        ledgerAmount: formatMoney(ledgerByCode.OUTPUT_IGST),
        variance: formatMoney(gstr3bOutputIgst.sub(ledgerByCode.OUTPUT_IGST)),
        isMatched: gstr3bOutputIgst.eq(ledgerByCode.OUTPUT_IGST),
      },
      {
        systemCode: 'INPUT_CGST',
        gstr3bAmount: formatMoney(gstr3bInputCgst),
        ledgerAmount: formatMoney(ledgerByCode.INPUT_CGST),
        variance: formatMoney(gstr3bInputCgst.sub(ledgerByCode.INPUT_CGST)),
        isMatched: gstr3bInputCgst.eq(ledgerByCode.INPUT_CGST),
      },
      {
        systemCode: 'INPUT_SGST',
        gstr3bAmount: formatMoney(gstr3bInputSgst),
        ledgerAmount: formatMoney(ledgerByCode.INPUT_SGST),
        variance: formatMoney(gstr3bInputSgst.sub(ledgerByCode.INPUT_SGST)),
        isMatched: gstr3bInputSgst.eq(ledgerByCode.INPUT_SGST),
      },
      {
        systemCode: 'INPUT_IGST',
        gstr3bAmount: formatMoney(gstr3bInputIgst),
        ledgerAmount: formatMoney(ledgerByCode.INPUT_IGST),
        variance: formatMoney(gstr3bInputIgst.sub(ledgerByCode.INPUT_IGST)),
        isMatched: gstr3bInputIgst.eq(ledgerByCode.INPUT_IGST),
      },
    ];

    return {
      period: {
        periodKey: period.periodKey,
        financialYear: period.financialYear,
        periodType: period.periodType,
        fromDate: period.fromDate.toISOString(),
        toDate: period.toDate.toISOString(),
      },
      gstr1VsGstr3bOutward: {
        gstr1TaxableValue: formatMoney(gstr1OutwardTaxable),
        gstr3bTaxableValue: formatMoney(gstr3bOutwardTaxable),
        taxableVariance: formatMoney(outwardTaxableVariance),
        gstr1TotalTax: formatMoney(gstr1OutwardTax),
        gstr3bTotalTax: formatMoney(gstr3bOutwardTax),
        taxVariance: formatMoney(outwardTaxVariance),
        gstr1Cgst: formatMoney(gstr1OutwardCgst),
        gstr3bCgst: formatMoney(gstr3bOutwardCgst),
        gstr1Sgst: formatMoney(gstr1OutwardSgst),
        gstr3bSgst: formatMoney(gstr3bOutwardSgst),
        gstr1Igst: formatMoney(gstr1OutwardIgst),
        gstr3bIgst: formatMoney(gstr3bOutwardIgst),
        isMatched:
          outwardTaxableVariance.eq(ZERO) && outwardTaxVariance.eq(ZERO),
      },
      gstr1VsSourceDocuments: {
        salesInvoiceCount: salesAgg._count._all,
        salesReturnCount: salesReturnAgg._count._all,
        sourceNetTaxable: formatMoney(sourceNetTaxable),
        gstr1NetTaxable: formatMoney(gstr1OutwardTaxable),
        taxableVariance: formatMoney(gstr1OutwardTaxable.sub(sourceNetTaxable)),
        sourceNetTax: formatMoney(sourceNetTax),
        gstr1NetTax: formatMoney(gstr1OutwardTax),
        taxVariance: formatMoney(gstr1OutwardTax.sub(sourceNetTax)),
        isMatched:
          gstr1OutwardTaxable.eq(sourceNetTaxable) &&
          gstr1OutwardTax.eq(sourceNetTax),
      },
      gstr3bItcVsSourceDocuments: {
        purchaseBillCount: purchaseBills.length,
        purchaseReturnCount: purchaseReturns.length,
        sourceEligibleTax: formatMoney(sourceEligibleTax),
        sourceIneligibleTax: formatMoney(sourceIneligibleTax),
        sourceReversedTax: formatMoney(
          sourceReversedTax.add(sourcePurchaseReturnEligibleTax),
        ),
        sourceNetItc: formatMoney(sourceNetItc),
        gstr3bNetItc: formatMoney(gstr3bNetItc),
        itcVariance: formatMoney(gstr3bNetItc.sub(sourceNetItc)),
        isMatched: gstr3bNetItc.eq(sourceNetItc),
      },
      gstVsAccountingLedger: {
        postedJournalLinesCount: ledgerLines.length,
        heads: ledgerComparison,
        allMatched: ledgerComparison.every((row) => row.isMatched),
      },
    };
  }

  // --- Filings Lifecycle ---

  async listFilings(businessId: string, query: ListGstFilingsQuery) {
    return this.prisma.gstFilingRecord.findMany({
      where: {
        businessId,
        ...(query.returnType ? { returnType: query.returnType } : {}),
        ...(query.financialYear ? { financialYear: query.financialYear } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.branchId ? { branchId: query.branchId } : {}),
      },
      orderBy: [{ fromDate: 'desc' }, { returnType: 'asc' }],
    });
  }

  private async buildFilingSnapshot(
    businessId: string,
    returnType: GstReturnType,
    period: ResolvedTaxPeriod,
    branchId?: string | null,
  ): Promise<Prisma.InputJsonValue> {
    if (returnType === GstReturnType.GSTR1) {
      const report = await this.getGstr1(businessId, {
        periodKey: period.periodKey,
        branchId: branchId ?? undefined,
      });
      return report.summary as unknown as Prisma.InputJsonValue;
    }

    const report = await this.getGstr3b(businessId, {
      periodKey: period.periodKey,
      branchId: branchId ?? undefined,
    });
    return {
      table3_1: report.table3_1,
      table4: report.table4,
      table6: report.table6,
    } as unknown as Prisma.InputJsonValue;
  }

  async reviewFiling(
    businessId: string,
    userId: string,
    input: ReviewGstFilingInput,
  ) {
    const ctx = await this.loadBusinessContext(businessId, input.branchId);
    const period = resolveTaxPeriodRange(
      input.periodKey,
      undefined,
      undefined,
      ctx.filingFrequency,
    );

    const existing = await this.prisma.gstFilingRecord.findUnique({
      where: {
        businessId_returnType_periodKey: {
          businessId,
          returnType: input.returnType,
          periodKey: period.periodKey,
        },
      },
    });

    if (existing?.status === GstFilingStatus.FILED) {
      throw new ConflictException(
        `${input.returnType} for period ${period.periodKey} is already FILED. Reopen it before reviewing again.`,
      );
    }

    const snapshot = await this.buildFilingSnapshot(
      businessId,
      input.returnType,
      period,
      input.branchId,
    );

    return this.prisma.$transaction(async (tx) => {
      const record = await tx.gstFilingRecord.upsert({
        where: {
          businessId_returnType_periodKey: {
            businessId,
            returnType: input.returnType,
            periodKey: period.periodKey,
          },
        },
        create: {
          businessId,
          branchId: input.branchId ?? null,
          returnType: input.returnType,
          periodKey: period.periodKey,
          financialYear: period.financialYear,
          fromDate: period.fromDate,
          toDate: period.toDate,
          status: GstFilingStatus.REVIEWED,
          summarySnapshot: snapshot,
          reviewedAt: new Date(),
          reviewedByUserId: userId,
          notes: input.notes ?? null,
        },
        update: {
          branchId: input.branchId ?? existing?.branchId ?? null,
          status: GstFilingStatus.REVIEWED,
          summarySnapshot: snapshot,
          reviewedAt: new Date(),
          reviewedByUserId: userId,
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId: userId,
          action: 'GST_FILING_REVIEWED',
          entityType: 'GstFilingRecord',
          entityId: record.id,
          payload: {
            returnType: record.returnType,
            periodKey: record.periodKey,
            status: record.status,
          },
        },
      });

      return record;
    });
  }

  async fileReturn(
    businessId: string,
    userId: string,
    input: FileGstFilingInput,
  ) {
    const ctx = await this.loadBusinessContext(businessId, input.branchId);
    const period = resolveTaxPeriodRange(
      input.periodKey,
      undefined,
      undefined,
      ctx.filingFrequency,
    );

    const existing = await this.prisma.gstFilingRecord.findUnique({
      where: {
        businessId_returnType_periodKey: {
          businessId,
          returnType: input.returnType,
          periodKey: period.periodKey,
        },
      },
    });

    if (existing?.status === GstFilingStatus.FILED) {
      throw new ConflictException(
        `${input.returnType} for period ${period.periodKey} is already FILED. Reopen it before filing again.`,
      );
    }

    const snapshot = await this.buildFilingSnapshot(
      businessId,
      input.returnType,
      period,
      input.branchId,
    );

    const filedRecord = await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const record = await tx.gstFilingRecord.upsert({
        where: {
          businessId_returnType_periodKey: {
            businessId,
            returnType: input.returnType,
            periodKey: period.periodKey,
          },
        },
        create: {
          businessId,
          branchId: input.branchId ?? null,
          returnType: input.returnType,
          periodKey: period.periodKey,
          financialYear: period.financialYear,
          fromDate: period.fromDate,
          toDate: period.toDate,
          status: GstFilingStatus.FILED,
          summarySnapshot: snapshot,
          acknowledgementNumber: input.acknowledgementNumber ?? null,
          reviewedAt: now,
          reviewedByUserId: userId,
          filedAt: now,
          filedByUserId: userId,
          notes: input.notes ?? null,
        },
        update: {
          branchId: input.branchId ?? existing?.branchId ?? null,
          status: GstFilingStatus.FILED,
          summarySnapshot: snapshot,
          acknowledgementNumber:
            input.acknowledgementNumber ??
            existing?.acknowledgementNumber ??
            null,
          filedAt: now,
          filedByUserId: userId,
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId: userId,
          action: 'GST_FILING_FILED',
          entityType: 'GstFilingRecord',
          entityId: record.id,
          payload: {
            returnType: record.returnType,
            periodKey: record.periodKey,
            acknowledgementNumber: record.acknowledgementNumber,
            status: record.status,
          },
        },
      });

      return record;
    });

    if (this.notificationsService) {
      try {
        await this.notificationsService.enqueueEvent({
          businessId,
          branchId: filedRecord.branchId,
          recipientUserId: userId,
          channel: 'IN_APP',
          eventType: 'GST_FILING_UPDATED',
          templateCode: 'GST_FILING_UPDATED',
          notificationType: 'SUCCESS',
          category: 'GST',
          subject: `GST ${filedRecord.returnType} (${filedRecord.periodKey}) marked ${filedRecord.status}`,
          body: `GST return ${filedRecord.returnType} for period ${filedRecord.periodKey} has been marked ${filedRecord.status} (Acknowledgement: ${filedRecord.acknowledgementNumber ?? 'N/A'}).`,
          variables: {
            returnType: filedRecord.returnType,
            periodKey: filedRecord.periodKey,
            status: filedRecord.status,
            acknowledgementNumber: filedRecord.acknowledgementNumber ?? 'N/A',
          },
          actionUrl: '/gst-reports',
          entityType: 'GstFilingRecord',
          entityId: filedRecord.id,
          idempotencyKey: `gst-filing-${filedRecord.id}-${filedRecord.status}`,
          createdByUserId: userId,
        });
        await this.notificationsService.processPendingOutbox({
          businessId,
          limit: 5,
        });
      } catch {
        // Non-blocking
      }
    }

    return filedRecord;
  }

  async reopenFiling(
    businessId: string,
    userId: string,
    filingId: string,
    input: ReopenGstFilingInput,
  ) {
    const existing = await this.prisma.gstFilingRecord.findFirst({
      where: { id: filingId, businessId },
    });

    if (!existing) {
      throw new NotFoundException('GST filing record not found');
    }

    if (
      existing.status !== GstFilingStatus.FILED &&
      existing.status !== GstFilingStatus.REVIEWED
    ) {
      throw new BadRequestException(
        `Cannot reopen filing in status "${existing.status}"`,
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.gstFilingRecord.update({
        where: { id: existing.id },
        data: {
          status: GstFilingStatus.REOPENED,
          reopenedAt: new Date(),
          reopenReason: input.reason,
          reopenedByUserId: userId,
        },
      });

      await tx.auditLog.create({
        data: {
          businessId,
          actorUserId: userId,
          action: 'GST_FILING_REOPENED',
          entityType: 'GstFilingRecord',
          entityId: updated.id,
          payload: {
            returnType: updated.returnType,
            periodKey: updated.periodKey,
            reason: input.reason,
          },
        },
      });

      return updated;
    });
  }
}

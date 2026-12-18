'use client';

import { Badge, Button, Card } from '@pl/ui';
import {
  ArrowRight,
  CheckCircle2,
  Download,
  FileCheck2,
  FileSpreadsheet,
  RefreshCw,
  Scale,
  Settings,
  AlertTriangle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  ApiClientError,
  downloadGstr1Export,
  downloadGstr3bExport,
  formatINRDisplay,
  getGstReconciliation,
  getGstr1Report,
  getGstr3bReport,
  getGstSettings,
  listGstFilings,
  type GstFilingRecord,
  type GstReconciliationReport,
  type Gstr1Report,
  type Gstr3bReport,
  type GstSettings,
} from '@/lib/api-client';
import {
  FILING_STATUS_LABELS,
  FILING_STATUS_TONE,
  getStateLabel,
  type GstTabKey,
} from './gst-helpers';

export interface GstDashboardTabProps {
  isAuthenticated: boolean;
  periodKey: string;
  branchId?: string;
  onNavigateTab: (tab: GstTabKey) => void;
}

export function GstDashboardTab({
  isAuthenticated,
  periodKey,
  branchId,
  onNavigateTab,
}: GstDashboardTabProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);

  const [settings, setSettings] = useState<GstSettings | null>(null);
  const [gstr1, setGstr1] = useState<Gstr1Report | null>(null);
  const [gstr3b, setGstr3b] = useState<Gstr3bReport | null>(null);
  const [reconciliation, setReconciliation] =
    useState<GstReconciliationReport | null>(null);
  const [filings, setFilings] = useState<GstFilingRecord[]>([]);

  const loadDashboard = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    setError(null);
    try {
      const [settingsRes, gstr1Res, gstr3bRes, reconRes, filingsRes] =
        await Promise.all([
          getGstSettings().catch(() => null),
          getGstr1Report({ periodKey, branchId }),
          getGstr3bReport({ periodKey, branchId }),
          getGstReconciliation({ periodKey, branchId }).catch(() => null),
          listGstFilings({ branchId }).catch(() => []),
        ]);
      setSettings(settingsRes);
      setGstr1(gstr1Res);
      setGstr3b(gstr3bRes);
      setReconciliation(reconRes);
      setFilings(filingsRes);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Failed to load GST dashboard summary',
      );
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, periodKey, branchId]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const gstr1Filing =
    filings.find(
      (f) => f.returnType === 'GSTR1' && f.periodKey === periodKey,
    ) ?? gstr1?.filingStatus ?? null;
  const gstr3bFiling =
    filings.find(
      (f) => f.returnType === 'GSTR3B' && f.periodKey === periodKey,
    ) ?? gstr3b?.filingStatus ?? null;

  const outwardTaxLiability =
    gstr1?.summary?.totalTax ??
    gstr3b?.table6?.outputTaxLiability?.total ??
    '0';
  const eligibleItc = gstr3b?.table4?.netItcAvailable?.total ?? '0';
  const netCashPayable = gstr3b?.table6?.totalCashPayable ?? '0';

  const handleQuickExport = async (
    kind: 'gstr1' | 'gstr3b',
    format: 'xlsx' | 'csv',
  ) => {
    const key = `${kind}-${format}`;
    setExporting(key);
    setError(null);
    try {
      if (kind === 'gstr1') {
        await downloadGstr1Export({ periodKey, branchId, format });
      } else {
        await downloadGstr3bExport({ periodKey, branchId, format });
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Export failed');
    } finally {
      setExporting(null);
    }
  };

  if (!isAuthenticated) {
    return (
      <Card className="p-6 text-center text-sm text-slate-600">
        Sign in to view GST liability, Input Tax Credit, reconciliation status, and return exports for{' '}
        <span className="font-semibold text-slate-900">{periodKey}</span>.
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700"
        >
          {error}
        </div>
      )}

      {/* GST Registration Status Banner */}
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              GSTIN
            </span>
            <span className="font-mono text-sm font-bold text-slate-900">
              {settings?.gstin || 'Not Configured'}
            </span>
            {settings?.registrationType && (
              <Badge tone="brand">{settings.registrationType}</Badge>
            )}
            {settings?.filingFrequency && (
              <Badge tone="neutral">{settings.filingFrequency}</Badge>
            )}
          </div>
          <p className="text-xs text-slate-500">
            {settings?.legalName || 'Legal name not set'} · State:{' '}
            {getStateLabel(settings?.stateCode)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            onClick={() => onNavigateTab('settings')}
            className="text-xs"
          >
            <Settings className="h-3.5 w-3.5" />
            <span>GST Configuration</span>
          </Button>
          <Button
            variant="secondary"
            onClick={() => void loadDashboard()}
            disabled={loading}
            className="text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </Button>
        </div>
      </Card>

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs font-medium text-slate-500">
            Outward Tax Liability
          </p>
          <p className="tabular-nums mt-1.5 text-xl font-bold text-slate-900">
            {loading ? '—' : formatINRDisplay(outwardTaxLiability)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Taxable: {formatINRDisplay(gstr1?.summary?.totalTaxableValue ?? '0')} ·{' '}
            {gstr1?.summary?.invoiceCount ?? 0} invoices
          </p>
        </Card>

        <Card className="p-4">
          <p className="text-xs font-medium text-slate-500">Eligible ITC</p>
          <p className="tabular-nums mt-1.5 text-xl font-bold text-emerald-700">
            {loading ? '—' : formatINRDisplay(eligibleItc)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Net ITC available in GSTR-3B Table 4
          </p>
        </Card>

        <Card className="p-4">
          <p className="text-xs font-medium text-slate-500">Net Cash Payable</p>
          <p className="tabular-nums mt-1.5 text-xl font-bold text-[#EA580C]">
            {loading ? '—' : formatINRDisplay(netCashPayable)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            After ITC utilisation &amp; RCM (Table 6)
          </p>
        </Card>

        <Card className="p-4">
          <p className="text-xs font-medium text-slate-500">
            Reconciliation Status
          </p>
          <div className="mt-2 flex items-center gap-2">
            {reconciliation ? (
              reconciliation.isReconciled ? (
                <Badge tone="green" className="gap-1">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Matched</span>
                </Badge>
              ) : (
                <Badge tone="amber" className="gap-1">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>Variance Detected</span>
                </Badge>
              )
            ) : (
              <Badge tone="neutral">Pending</Badge>
            )}
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('reconciliation')}
            className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#EA580C] hover:underline"
          >
            <span>Inspect Reconciliation</span>
            <ArrowRight className="h-3 w-3" />
          </button>
        </Card>
      </div>

      {/* Return Filing Cards & Quick Exports */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="flex flex-col justify-between gap-4 p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="h-4 w-4 text-[#EA580C]" />
                <h2 className="text-base font-semibold text-slate-900">
                  GSTR-1 (Outward Supplies)
                </h2>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                B2B, B2C Large/Others, Credit/Debit Notes, Exports, HSN &amp; Document Summary for{' '}
                <span className="font-semibold text-slate-700">{periodKey}</span>.
              </p>
            </div>
            <Badge
              tone={
                gstr1Filing ? FILING_STATUS_TONE[gstr1Filing.status] : 'neutral'
              }
            >
              {gstr1Filing ? FILING_STATUS_LABELS[gstr1Filing.status] : 'Draft'}
            </Badge>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                onClick={() => void handleQuickExport('gstr1', 'xlsx')}
                disabled={exporting !== null}
                className="text-xs"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{exporting === 'gstr1-xlsx' ? 'Exporting...' : 'Export .xlsx'}</span>
              </Button>
              <Button
                variant="secondary"
                onClick={() => void handleQuickExport('gstr1', 'csv')}
                disabled={exporting !== null}
                className="text-xs"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{exporting === 'gstr1-csv' ? 'Exporting...' : 'Export .csv'}</span>
              </Button>
            </div>
            <Button onClick={() => onNavigateTab('gstr1')} className="text-xs">
              <span>Open GSTR-1</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </Card>

        <Card className="flex flex-col justify-between gap-4 p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <FileCheck2 className="h-4 w-4 text-[#EA580C]" />
                <h2 className="text-base font-semibold text-slate-900">
                  GSTR-3B (Monthly / Quarterly Summary)
                </h2>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Tables 3.1, 3.1.1, 3.2, Eligible ITC (Table 4), Exempt Inward (Table 5) &amp; Tax Payment (Table 6).
              </p>
            </div>
            <Badge
              tone={
                gstr3bFiling
                  ? FILING_STATUS_TONE[gstr3bFiling.status]
                  : 'neutral'
              }
            >
              {gstr3bFiling ? FILING_STATUS_LABELS[gstr3bFiling.status] : 'Draft'}
            </Badge>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                onClick={() => void handleQuickExport('gstr3b', 'xlsx')}
                disabled={exporting !== null}
                className="text-xs"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{exporting === 'gstr3b-xlsx' ? 'Exporting...' : 'Export .xlsx'}</span>
              </Button>
              <Button
                variant="secondary"
                onClick={() => void handleQuickExport('gstr3b', 'csv')}
                disabled={exporting !== null}
                className="text-xs"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{exporting === 'gstr3b-csv' ? 'Exporting...' : 'Export .csv'}</span>
              </Button>
            </div>
            <Button onClick={() => onNavigateTab('gstr3b')} className="text-xs">
              <span>Open GSTR-3B</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </Card>
      </div>

      {/* Quick Navigation Footer */}
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex items-center gap-2 text-xs text-slate-600">
          <Scale className="h-4 w-4 text-[#EA580C]" />
          <span>
            Verify GSTR-1 vs GSTR-3B, Sales/Purchases, and M19 Ledger balances before marking returns as filed.
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            onClick={() => onNavigateTab('reconciliation')}
            className="text-xs"
          >
            Reconciliation
          </Button>
          <Button
            variant="secondary"
            onClick={() => onNavigateTab('filings')}
            className="text-xs"
          >
            Filing History
          </Button>
        </div>
      </Card>
    </div>
  );
}

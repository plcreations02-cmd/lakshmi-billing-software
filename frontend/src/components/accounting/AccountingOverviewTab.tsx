'use client';

import { Badge, Button, Card } from '@pl/ui';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  FileSpreadsheet,
  Landmark,
  Plus,
  RefreshCw,
  Scale,
  TrendingUp,
  AlertTriangle,
} from 'lucide-react';
import {
  formatINRDisplay,
  type AccountingSummaryResponse,
} from '@/lib/api-client';
import { toNumber } from './accounting-helpers';

export type AccountingTabKey =
  | 'overview'
  | 'coa'
  | 'journals'
  | 'ledger'
  | 'trial-balance'
  | 'pnl'
  | 'balance-sheet'
  | 'opening-balances';

interface AccountingOverviewTabProps {
  summary: AccountingSummaryResponse | null;
  loading: boolean;
  isAuthenticated: boolean;
  onRefresh: () => void;
  onNavigateTab: (tab: AccountingTabKey) => void;
  onOpenCreateJournal: () => void;
}

export function AccountingOverviewTab({
  summary,
  loading,
  isAuthenticated,
  onRefresh,
  onNavigateTab,
  onOpenCreateJournal,
}: AccountingOverviewTabProps) {
  const netProfitNum = toNumber(summary?.netProfit);
  const isProfitPositive = netProfitNum >= 0;
  const isBalanced = summary ? summary.trialBalanceBalanced : true;

  return (
    <div className="space-y-4">
      {/* Header Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Financial Position &amp; Ledger Overview
          </h2>
          <p className="text-xs text-slate-500">
            Double-entry general ledger summary, trial balance health, and quick access to statutory reports.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isAuthenticated && (
            <>
              <Button
                variant="secondary"
                onClick={onRefresh}
                disabled={loading}
                className="text-xs"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </Button>
              <Button onClick={onOpenCreateJournal} className="text-xs">
                <Plus className="h-3.5 w-3.5" />
                <span>Create Manual Journal</span>
              </Button>
            </>
          )}
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs font-medium text-slate-500">Total Assets</p>
          <p className="tabular-nums mt-1.5 text-xl font-bold text-slate-900">
            {formatINRDisplay(summary?.totalAssets ?? '0')}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">Cash, bank, AR &amp; inventory</p>
        </Card>

        <Card className="p-4">
          <p className="text-xs font-medium text-slate-500">Total Liabilities</p>
          <p className="tabular-nums mt-1.5 text-xl font-bold text-slate-900">
            {formatINRDisplay(summary?.totalLiabilities ?? '0')}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">AP, GST payable &amp; duties</p>
        </Card>

        <Card className="p-4">
          <p className="text-xs font-medium text-slate-500">Total Equity</p>
          <p className="tabular-nums mt-1.5 text-xl font-bold text-slate-900">
            {formatINRDisplay(summary?.totalEquity ?? '0')}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">Capital &amp; opening equity</p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-slate-500">Trial Balance</p>
            <Badge tone={isBalanced ? 'green' : 'red'}>
              {isBalanced ? (
                <span className="inline-flex items-center gap-1">
                  <CheckCircle2 className="h-3 w-3" /> Balanced
                </span>
              ) : (
                <span className="inline-flex items-center gap-1">
                  <AlertTriangle className="h-3 w-3" /> Imbalanced
                </span>
              )}
            </Badge>
          </div>
          <p className="tabular-nums mt-1.5 text-xl font-bold text-slate-900">
            {isBalanced
              ? '₹0.00 Diff'
              : formatINRDisplay(summary?.trialBalanceDifference ?? '0')}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {summary?.postedJournalsCount ?? 0} posted · {summary?.draftJournalsCount ?? 0} draft
          </p>
        </Card>
      </div>

      {/* Revenue, Expenses, Net Profit */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs font-medium text-slate-500">Net Revenue</p>
          <p className="tabular-nums mt-1.5 text-xl font-bold text-emerald-700">
            {formatINRDisplay(summary?.netRevenue ?? '0')}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">Sales revenue less returns</p>
        </Card>

        <Card className="p-4">
          <p className="text-xs font-medium text-slate-500">Total Expenses</p>
          <p className="tabular-nums mt-1.5 text-xl font-bold text-rose-700">
            {formatINRDisplay(summary?.totalExpenses ?? '0')}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">COGS &amp; operating expenses</p>
        </Card>

        <Card className="border-orange-200 bg-orange-50/40 p-4">
          <p className="text-xs font-medium text-slate-600">Net Profit / Loss</p>
          <p
            className={`tabular-nums mt-1.5 text-xl font-bold ${
              isProfitPositive ? 'text-emerald-700' : 'text-rose-700'
            }`}
          >
            {formatINRDisplay(summary?.netProfit ?? '0')}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {isProfitPositive ? 'Net surplus for period' : 'Net deficit for period'}
          </p>
        </Card>
      </div>

      {/* Quick Links to Reports & Workflows */}
      <Card className="p-5">
        <h3 className="text-sm font-semibold text-slate-900">
          Accounting Workflows &amp; Financial Statements
        </h3>
        <p className="mt-0.5 text-xs text-slate-500">
          Jump directly to ledger inspection, statutory financial statements, or journal management.
        </p>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <button
            type="button"
            onClick={() => onNavigateTab('trial-balance')}
            className="flex flex-col justify-between rounded-lg border border-slate-200 bg-[#F8FAFC] p-3.5 text-left transition-colors hover:border-[#EA580C]/50 hover:bg-orange-50/40"
          >
            <div className="flex items-center justify-between">
              <Scale className="h-4 w-4 text-[#EA580C]" />
              <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
            </div>
            <div className="mt-3">
              <p className="text-sm font-semibold text-slate-900">Trial Balance</p>
              <p className="mt-0.5 text-xs text-slate-500">
                Opening, period &amp; closing debit/credit verification
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('pnl')}
            className="flex flex-col justify-between rounded-lg border border-slate-200 bg-[#F8FAFC] p-3.5 text-left transition-colors hover:border-[#EA580C]/50 hover:bg-orange-50/40"
          >
            <div className="flex items-center justify-between">
              <TrendingUp className="h-4 w-4 text-[#EA580C]" />
              <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
            </div>
            <div className="mt-3">
              <p className="text-sm font-semibold text-slate-900">Profit &amp; Loss</p>
              <p className="mt-0.5 text-xs text-slate-500">
                Revenue, COGS, gross profit &amp; net profit by Indian FY
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('balance-sheet')}
            className="flex flex-col justify-between rounded-lg border border-slate-200 bg-[#F8FAFC] p-3.5 text-left transition-colors hover:border-[#EA580C]/50 hover:bg-orange-50/40"
          >
            <div className="flex items-center justify-between">
              <Landmark className="h-4 w-4 text-[#EA580C]" />
              <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
            </div>
            <div className="mt-3">
              <p className="text-sm font-semibold text-slate-900">Balance Sheet</p>
              <p className="mt-0.5 text-xs text-slate-500">
                Assets, liabilities &amp; equity equation check
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('ledger')}
            className="flex flex-col justify-between rounded-lg border border-slate-200 bg-[#F8FAFC] p-3.5 text-left transition-colors hover:border-[#EA580C]/50 hover:bg-orange-50/40"
          >
            <div className="flex items-center justify-between">
              <BookOpen className="h-4 w-4 text-[#EA580C]" />
              <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
            </div>
            <div className="mt-3">
              <p className="text-sm font-semibold text-slate-900">General Ledger</p>
              <p className="mt-0.5 text-xs text-slate-500">
                Account-wise running balance &amp; source drill-down
              </p>
            </div>
          </button>
        </div>

        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => onNavigateTab('coa')}
            className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-700 hover:border-[#EA580C]/40 hover:text-[#EA580C]"
          >
            <span>Manage Chart of Accounts ({summary?.totalAccounts ?? 0})</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('journals')}
            className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-700 hover:border-[#EA580C]/40 hover:text-[#EA580C]"
          >
            <span>Browse Journal Entries</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('opening-balances')}
            className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-medium text-slate-700 hover:border-[#EA580C]/40 hover:text-[#EA580C]"
          >
            <span className="inline-flex items-center gap-1.5">
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#EA580C]" />
              Post Opening Balances
            </span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </Card>
    </div>
  );
}

'use client';

import { Badge, Button, Card } from '@pl/ui';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  Loader2,
  Search,
  Settings2,
  ShieldAlert,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  formatINRDisplay,
  getCreditSettings,
  getCustomerCreditDetail,
  listCustomerCredit,
  updateCreditSettings,
  updateCustomerCredit,
  type BusinessCreditSettings,
  type CreditHealthStatus,
  type CustomerCreditDetailResponse,
  type CustomerCreditSummary,
  type ListCustomerCreditResponse,
} from '@/lib/api-client';

const STATUS_BADGE: Record<
  CreditHealthStatus,
  { label: string; tone: 'green' | 'amber' | 'red' | 'blue' | 'neutral' }
> = {
  UNLIMITED: { label: 'Unlimited', tone: 'blue' },
  OK: { label: 'Healthy', tone: 'green' },
  NEAR_LIMIT: { label: 'Near Limit', tone: 'amber' },
  OVER_LIMIT: { label: 'Over Limit', tone: 'red' },
  BLOCKED: { label: 'Blocked', tone: 'red' },
};

export interface CreditLimitsTabProps {
  isAuthenticated: boolean;
  branchId?: string;
  onError: (msg: string | null) => void;
  onNotice: (msg: string | null) => void;
}

export function CreditLimitsTab({
  isAuthenticated,
  branchId,
  onError,
  onNotice,
}: CreditLimitsTabProps) {
  const [loading, setLoading] = useState(false);
  const [settings, setSettings] = useState<BusinessCreditSettings | null>(null);
  const [creditData, setCreditData] = useState<ListCustomerCreditResponse | null>(
    null,
  );

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<CreditHealthStatus | ''>('');
  const [page, setPage] = useState(1);

  // Business Defaults form
  const [defaultUnlimited, setDefaultUnlimited] = useState(true);
  const [defaultCreditLimit, setDefaultCreditLimit] = useState('');
  const [warningThreshold, setWarningThreshold] = useState('80');
  const [blockOnLimitExceeded, setBlockOnLimitExceeded] = useState(true);
  const [savingDefaults, setSavingDefaults] = useState(false);

  // Customer Configure Modal
  const [editingCustomer, setEditingCustomer] =
    useState<CustomerCreditSummary | null>(null);
  const [custUnlimited, setCustUnlimited] = useState(false);
  const [custLimit, setCustLimit] = useState('');
  const [custWarning, setCustWarning] = useState('');
  const [custBlockMode, setCustBlockMode] = useState<'inherit' | 'true' | 'false'>(
    'inherit',
  );
  const [savingCustomer, setSavingCustomer] = useState(false);

  // Customer Detail Drawer/Modal
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailData, setDetailData] =
    useState<CustomerCreditDetailResponse | null>(null);

  const loadData = useCallback(async () => {
    if (!isAuthenticated) {
      setSettings(null);
      setCreditData(null);
      return;
    }

    setLoading(true);
    try {
      const [settingsResp, listResp] = await Promise.all([
        getCreditSettings(),
        listCustomerCredit({
          search: search.trim() || undefined,
          status: statusFilter || undefined,
          branchId,
          page,
          limit: 20,
        }),
      ]);
      setSettings(settingsResp);
      setDefaultUnlimited(settingsResp.defaultUnlimited);
      setDefaultCreditLimit(settingsResp.defaultCreditLimit ?? '');
      setWarningThreshold(settingsResp.warningThresholdPercent ?? '80');
      setBlockOnLimitExceeded(settingsResp.blockOnLimitExceeded);
      setCreditData(listResp);
    } catch (err) {
      onError(
        err instanceof Error ? err.message : 'Failed to load credit limits.',
      );
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, search, statusFilter, branchId, page, onError]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSaveDefaults = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!defaultUnlimited) {
      const parsed = Number.parseFloat(defaultCreditLimit);
      if (!Number.isFinite(parsed) || parsed < 0) {
        onError('Enter a valid non-negative default credit limit.');
        return;
      }
    }
    const parsedWarn = Number.parseFloat(warningThreshold);
    if (!Number.isFinite(parsedWarn) || parsedWarn < 1 || parsedWarn > 100) {
      onError('Warning threshold must be between 1% and 100%.');
      return;
    }

    setSavingDefaults(true);
    onError(null);
    try {
      const updated = await updateCreditSettings({
        defaultUnlimited,
        defaultCreditLimit: defaultUnlimited
          ? null
          : Number.parseFloat(defaultCreditLimit || '0').toFixed(2),
        warningThresholdPercent: parsedWarn.toFixed(2),
        blockOnLimitExceeded,
      });
      setSettings(updated);
      onNotice('Business credit defaults updated.');
      await loadData();
    } catch (err) {
      onError(
        err instanceof Error
          ? err.message
          : 'Failed to update business credit defaults.',
      );
    } finally {
      setSavingDefaults(false);
    }
  };

  const openConfigureModal = (cust: CustomerCreditSummary) => {
    setEditingCustomer(cust);
    setCustUnlimited(cust.isCreditUnlimited);
    setCustLimit(cust.creditLimit ?? '');
    setCustWarning(cust.creditWarningThresholdPercent ?? '');
    setCustBlockMode(
      cust.creditBlockEnabled === null || cust.creditBlockEnabled === undefined
        ? 'inherit'
        : cust.creditBlockEnabled
          ? 'true'
          : 'false',
    );
  };

  const handleSaveCustomerCredit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCustomer) return;

    if (!custUnlimited && custLimit.trim() !== '') {
      const parsed = Number.parseFloat(custLimit);
      if (!Number.isFinite(parsed) || parsed < 0) {
        onError('Customer credit limit must be a valid non-negative amount.');
        return;
      }
    }

    if (custWarning.trim() !== '') {
      const parsedWarn = Number.parseFloat(custWarning);
      if (!Number.isFinite(parsedWarn) || parsedWarn < 1 || parsedWarn > 100) {
        onError('Customer warning threshold must be between 1% and 100%.');
        return;
      }
    }

    setSavingCustomer(true);
    onError(null);
    try {
      await updateCustomerCredit(editingCustomer.partyId, {
        isCreditUnlimited: custUnlimited,
        creditLimit:
          custUnlimited || custLimit.trim() === ''
            ? null
            : Number.parseFloat(custLimit).toFixed(2),
        creditWarningThresholdPercent:
          custWarning.trim() === ''
            ? null
            : Number.parseFloat(custWarning).toFixed(2),
        creditBlockEnabled:
          custBlockMode === 'inherit' ? null : custBlockMode === 'true',
      });
      onNotice(`Credit limit updated for ${editingCustomer.name}.`);
      setEditingCustomer(null);
      await loadData();
    } catch (err) {
      onError(
        err instanceof Error
          ? err.message
          : 'Failed to update customer credit limit.',
      );
    } finally {
      setSavingCustomer(false);
    }
  };

  const openDetailModal = async (partyId: string) => {
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailData(null);
    try {
      const resp = await getCustomerCreditDetail(partyId);
      setDetailData(resp);
    } catch (err) {
      onError(
        err instanceof Error
          ? err.message
          : 'Failed to load customer credit detail.',
      );
      setDetailOpen(false);
    } finally {
      setDetailLoading(false);
    }
  };

  const rawSummary = creditData?.summary;
  const summary = {
    totalExposure: rawSummary?.totalExposure ?? '0',
    totalOverdue: rawSummary?.totalOverdue ?? '0',
    nearLimitCount:
      rawSummary?.nearLimitCount ?? rawSummary?.warningCount ?? 0,
    overLimitCount:
      rawSummary?.overLimitCount ?? rawSummary?.exceededCount ?? 0,
    totalCustomers: rawSummary?.totalCustomers ?? 0,
  };

  const customers = creditData?.items ?? [];

  return (
    <div className="space-y-4">
      {/* KPI Summary Cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="border border-[#E5E7EB] bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Total Exposure</p>
          <p
            data-testid="credit-kpi-exposure"
            className="tabular-nums mt-1 text-xl font-bold text-slate-900"
          >
            {formatINRDisplay(summary.totalExposure)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Across {summary.totalCustomers} customer
            {summary.totalCustomers === 1 ? '' : 's'}
          </p>
        </Card>

        <Card className="border border-[#E5E7EB] bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Overdue Receivables</p>
          <p
            data-testid="credit-kpi-overdue"
            className="tabular-nums mt-1 text-xl font-bold text-[#DC2626]"
          >
            {formatINRDisplay(summary.totalOverdue)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">Past invoice due date</p>
        </Card>

        <Card className="border border-[#E5E7EB] bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Near-Limit Customers</p>
          <p
            data-testid="credit-kpi-near-limit"
            className="tabular-nums mt-1 text-xl font-bold text-[#D97706]"
          >
            {summary.nearLimitCount}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Above {settings?.warningThresholdPercent ?? '80'}% utilization
          </p>
        </Card>

        <Card className="border border-[#E5E7EB] bg-white p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">Over-Limit Customers</p>
          <p
            data-testid="credit-kpi-over-limit"
            className="tabular-nums mt-1 text-xl font-bold text-[#DC2626]"
          >
            {summary.overLimitCount}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Exceeds configured credit limit
          </p>
        </Card>
      </div>

      {/* Business Credit Defaults Card */}
      <Card className="border border-[#E5E7EB] bg-white p-4 shadow-xs">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FFF7ED] text-[#EA580C]">
              <Settings2 className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Business Credit Defaults
              </h2>
              <p className="text-xs text-slate-500">
                Fallback credit policy when a customer has no custom override.
              </p>
            </div>
          </div>
        </div>

        <form
          onSubmit={handleSaveDefaults}
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end"
        >
          <div className="flex items-center gap-2 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-3 py-2">
            <input
              id="biz-default-unlimited"
              type="checkbox"
              checked={defaultUnlimited}
              onChange={(e) => setDefaultUnlimited(e.target.checked)}
              disabled={!isAuthenticated}
              className="h-4 w-4 rounded border-slate-300 text-[#EA580C] focus:ring-[#EA580C]"
            />
            <label
              htmlFor="biz-default-unlimited"
              className="text-xs font-medium text-slate-800"
            >
              Unlimited by default
            </label>
          </div>

          <div>
            <label
              htmlFor="biz-default-limit"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Default Credit Limit (₹)
            </label>
            <input
              id="biz-default-limit"
              type="number"
              min="0"
              step="0.01"
              disabled={!isAuthenticated || defaultUnlimited}
              value={defaultUnlimited ? '' : defaultCreditLimit}
              onChange={(e) => setDefaultCreditLimit(e.target.value)}
              placeholder={defaultUnlimited ? 'Unlimited' : '50000.00'}
              className="tabular-nums w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100 disabled:text-slate-400 focus:border-[#EA580C] focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="biz-warning-threshold"
              className="mb-1 block text-xs font-semibold text-slate-700"
            >
              Warning Threshold (%)
            </label>
            <input
              id="biz-warning-threshold"
              type="number"
              min="1"
              max="100"
              step="1"
              disabled={!isAuthenticated}
              value={warningThreshold}
              onChange={(e) => setWarningThreshold(e.target.value)}
              className="tabular-nums w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100 focus:border-[#EA580C] focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-3 py-2">
            <input
              id="biz-block-exceeded"
              type="checkbox"
              checked={blockOnLimitExceeded}
              onChange={(e) => setBlockOnLimitExceeded(e.target.checked)}
              disabled={!isAuthenticated}
              className="h-4 w-4 rounded border-slate-300 text-[#EA580C] focus:ring-[#EA580C]"
            />
            <label
              htmlFor="biz-block-exceeded"
              className="text-xs font-medium text-slate-800"
            >
              Block when limit exceeded
            </label>
          </div>

          <div>
            <Button
              type="submit"
              disabled={!isAuthenticated || savingDefaults}
              className="w-full bg-[#EA580C] text-white hover:bg-[#C2410C]"
            >
              {savingDefaults ? (
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Saving...
                </span>
              ) : (
                'Save Defaults'
              )}
            </Button>
          </div>
        </form>
      </Card>

      {/* Customer Credit Table */}
      <Card className="border border-[#E5E7EB] bg-white p-4 shadow-xs">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Customer Credit Limits &amp; Exposure
            </h2>
            <p className="text-xs text-slate-500">
              Monitor live credit utilization and configure per-customer limits.
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search customer or phone..."
                className="w-full rounded-lg border border-[#E5E7EB] bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none sm:w-56"
              />
            </div>

            <select
              aria-label="Filter by credit status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as CreditHealthStatus | '');
                setPage(1);
              }}
              className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-[#EA580C] focus:outline-none"
            >
              <option value="">All Statuses</option>
              <option value="OVER_LIMIT">Over Limit</option>
              <option value="BLOCKED">Blocked</option>
              <option value="NEAR_LIMIT">Near Limit</option>
              <option value="OK">Healthy</option>
              <option value="UNLIMITED">Unlimited</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className="space-y-2">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="h-12 animate-pulse rounded-lg bg-[#F8FAFC]" />
            ))}
          </div>
        ) : customers.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#E5E7EB] bg-[#F8FAFC] p-8 text-center">
            <p className="text-sm font-medium text-slate-700">
              {isAuthenticated
                ? 'No customers match the current credit filters.'
                : 'Sign in to view and configure customer credit limits.'}
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E5E7EB] text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <th className="pb-2.5 pr-3">Customer</th>
                    <th className="pb-2.5 pr-3 text-right">Credit Limit</th>
                    <th className="pb-2.5 pr-3 text-right">Exposure</th>
                    <th className="pb-2.5 pr-3 text-right">Available</th>
                    <th className="pb-2.5 pr-3 text-right">Overdue</th>
                    <th className="pb-2.5 pr-3">Status</th>
                    <th className="pb-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB]">
                  {customers.map((cust) => {
                    const badge = STATUS_BADGE[cust.status] ?? {
                      label: cust.status,
                      tone: 'neutral' as const,
                    };
                    return (
                      <tr key={cust.partyId} className="hover:bg-[#F8FAFC]">
                        <td className="py-3 pr-3">
                          <p className="font-semibold text-slate-900">{cust.name}</p>
                          <p className="text-[11px] text-slate-500">
                            {cust.phone || cust.email || 'No contact'} ·{' '}
                            {cust.openInvoicesCount} open invoice
                            {cust.openInvoicesCount === 1 ? '' : 's'}
                          </p>
                        </td>
                        <td className="tabular-nums py-3 pr-3 text-right font-medium text-slate-800">
                          {cust.effectiveUnlimited
                            ? 'Unlimited'
                            : formatINRDisplay(cust.effectiveCreditLimit ?? '0')}
                        </td>
                        <td className="tabular-nums py-3 pr-3 text-right font-semibold text-slate-900">
                          {formatINRDisplay(cust.currentExposure)}
                          {cust.utilizationPercent !== null &&
                            cust.utilizationPercent !== undefined && (
                            <span className="block text-[10px] font-normal text-slate-500">
                              {Number(cust.utilizationPercent).toFixed(0)}% used
                            </span>
                          )}
                        </td>
                        <td className="tabular-nums py-3 pr-3 text-right font-medium text-[#15803D]">
                          {cust.effectiveUnlimited || cust.availableCredit === null
                            ? 'Unlimited'
                            : formatINRDisplay(cust.availableCredit)}
                        </td>
                        <td className="tabular-nums py-3 pr-3 text-right font-medium text-[#DC2626]">
                          {formatINRDisplay(cust.overdueAmount)}
                        </td>
                        <td className="py-3 pr-3">
                          <Badge tone={badge.tone}>{badge.label}</Badge>
                        </td>
                        <td className="py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openConfigureModal(cust)}
                              className="inline-flex items-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-[#EA580C] hover:text-[#EA580C]"
                            >
                              <SlidersHorizontal className="h-3 w-3" />
                              Configure
                            </button>
                            <button
                              type="button"
                              onClick={() => void openDetailModal(cust.partyId)}
                              className="inline-flex items-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Eye className="h-3 w-3" />
                              Details
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="space-y-3 md:hidden">
              {customers.map((cust) => {
                const badge = STATUS_BADGE[cust.status] ?? {
                  label: cust.status,
                  tone: 'neutral' as const,
                };
                return (
                  <div
                    key={cust.partyId}
                    className="rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-900">
                          {cust.name}
                        </p>
                        <p className="text-xs text-slate-500">
                          {cust.phone || 'No phone'}
                        </p>
                      </div>
                      <Badge tone={badge.tone}>{badge.label}</Badge>
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <p className="text-[11px] text-slate-500">Credit Limit</p>
                        <p className="tabular-nums font-semibold text-slate-900">
                          {cust.effectiveUnlimited
                            ? 'Unlimited'
                            : formatINRDisplay(cust.effectiveCreditLimit ?? '0')}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-500">Exposure</p>
                        <p className="tabular-nums font-semibold text-slate-900">
                          {formatINRDisplay(cust.currentExposure)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-500">Available</p>
                        <p className="tabular-nums font-semibold text-[#15803D]">
                          {cust.effectiveUnlimited || cust.availableCredit === null
                            ? 'Unlimited'
                            : formatINRDisplay(cust.availableCredit)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-slate-500">Overdue</p>
                        <p className="tabular-nums font-semibold text-[#DC2626]">
                          {formatINRDisplay(cust.overdueAmount)}
                        </p>
                      </div>
                    </div>

                    <div className="mt-3 flex items-center gap-2 border-t border-[#E5E7EB] pt-2.5">
                      <button
                        type="button"
                        onClick={() => openConfigureModal(cust)}
                        className="flex-1 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                      >
                        Configure Limit
                      </button>
                      <button
                        type="button"
                        onClick={() => void openDetailModal(cust.partyId)}
                        className="flex-1 rounded-lg bg-[#EA580C] px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        View Details
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {creditData && creditData.totalPages > 1 && (
              <div className="mt-4 flex items-center justify-between border-t border-[#E5E7EB] pt-3 text-xs text-slate-600">
                <span>
                  Page {creditData.page} of {creditData.totalPages}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={page >= creditData.totalPages}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </Card>

      {/* Configure Customer Credit Limit Modal */}
      {editingCustomer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[1px]"
          onClick={() => setEditingCustomer(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Configure credit limit for ${editingCustomer.name}`}
            className="w-full max-w-md rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Configure Credit Limit
                </h3>
                <p className="text-xs text-slate-500">{editingCustomer.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingCustomer(null)}
                aria-label="Close credit configuration modal"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCustomerCredit} className="mt-4 space-y-3.5">
              <div className="flex items-center gap-2 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-3 py-2">
                <input
                  id="cust-credit-unlimited"
                  type="checkbox"
                  checked={custUnlimited}
                  onChange={(e) => setCustUnlimited(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#EA580C] focus:ring-[#EA580C]"
                />
                <label
                  htmlFor="cust-credit-unlimited"
                  className="text-xs font-medium text-slate-800"
                >
                  Unlimited credit for this customer
                </label>
              </div>

              <div>
                <label
                  htmlFor="cust-credit-limit"
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  Credit Limit (₹)
                </label>
                <input
                  id="cust-credit-limit"
                  type="number"
                  min="0"
                  step="0.01"
                  disabled={custUnlimited}
                  value={custUnlimited ? '' : custLimit}
                  onChange={(e) => setCustLimit(e.target.value)}
                  placeholder={
                    custUnlimited
                      ? 'Unlimited'
                      : 'Leave blank to use business default'
                  }
                  className="tabular-nums w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100 focus:border-[#EA580C] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="cust-credit-warning"
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  Warning Threshold (%)
                </label>
                <input
                  id="cust-credit-warning"
                  type="number"
                  min="1"
                  max="100"
                  step="1"
                  value={custWarning}
                  onChange={(e) => setCustWarning(e.target.value)}
                  placeholder={`Default (${settings?.warningThresholdPercent ?? '80'}%)`}
                  className="tabular-nums w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#EA580C] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="cust-credit-block"
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  Block Policy on Limit Exceeded
                </label>
                <select
                  id="cust-credit-block"
                  value={custBlockMode}
                  onChange={(e) =>
                    setCustBlockMode(
                      e.target.value as 'inherit' | 'true' | 'false',
                    )
                  }
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#EA580C] focus:outline-none"
                >
                  <option value="inherit">
                    Inherit Business Default (
                    {settings?.blockOnLimitExceeded ? 'Block' : 'Warn Only'})
                  </option>
                  <option value="true">Block invoices over limit</option>
                  <option value="false">Warn only (allow without override)</option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-[#E5E7EB] pt-3">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setEditingCustomer(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={savingCustomer}
                  className="bg-[#EA580C] text-white hover:bg-[#C2410C]"
                >
                  {savingCustomer ? 'Saving...' : 'Save Credit Limit'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Customer Credit Detail Drawer/Modal */}
      {detailOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-end bg-black/45 backdrop-blur-[1px]"
          onClick={() => setDetailOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Customer credit details"
            className="flex h-full w-full max-w-lg flex-col bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#E5E7EB] px-5 py-4">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-[#EA580C]" />
                <h3 className="text-base font-semibold text-slate-900">
                  {detailData?.customer.name ?? 'Customer Credit Details'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailOpen(false)}
                aria-label="Close customer credit details"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {detailLoading ? (
                <div className="flex items-center justify-center py-12 text-sm text-slate-500">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Loading credit profile...
                </div>
              ) : detailData ? (
                <div className="space-y-5">
                  <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-3.5 text-xs">
                    <div>
                      <p className="text-slate-500">Effective Limit</p>
                      <p className="tabular-nums mt-0.5 text-sm font-bold text-slate-900">
                        {detailData.customer.effectiveUnlimited
                          ? 'Unlimited'
                          : formatINRDisplay(
                              detailData.customer.effectiveCreditLimit ?? '0',
                            )}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500">Current Exposure</p>
                      <p className="tabular-nums mt-0.5 text-sm font-bold text-slate-900">
                        {formatINRDisplay(detailData.customer.currentExposure)}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500">Available Credit</p>
                      <p className="tabular-nums mt-0.5 text-sm font-bold text-[#15803D]">
                        {detailData.customer.effectiveUnlimited ||
                        detailData.customer.availableCredit === null
                          ? 'Unlimited'
                          : formatINRDisplay(detailData.customer.availableCredit)}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500">Overdue Amount</p>
                      <p className="tabular-nums mt-0.5 text-sm font-bold text-[#DC2626]">
                        {formatINRDisplay(detailData.customer.overdueAmount)}
                      </p>
                    </div>
                  </div>

                  <div>
                    <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Open Invoices ({detailData.openInvoices.length})
                    </h4>
                    {detailData.openInvoices.length === 0 ? (
                      <p className="rounded-lg border border-dashed border-[#E5E7EB] p-4 text-xs text-slate-500">
                        No unpaid or partial invoices.
                      </p>
                    ) : (
                      <ul className="divide-y divide-[#E5E7EB] rounded-xl border border-[#E5E7EB]">
                        {detailData.openInvoices.map((inv) => (
                          <li key={inv.id} className="p-3 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-slate-900">
                                {inv.invoiceNumber}
                              </span>
                              <span className="tabular-nums font-bold text-slate-900">
                                {formatINRDisplay(inv.outstandingAmount)}
                              </span>
                            </div>
                            <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                              <span>
                                Due:{' '}
                                {inv.dueDate
                                  ? new Date(inv.dueDate).toLocaleDateString('en-IN')
                                  : 'On receipt'}
                              </span>
                              {inv.daysOverdue > 0 ? (
                                <span className="font-semibold text-[#DC2626]">
                                  {inv.daysOverdue}d overdue
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[#15803D]">
                                  <CheckCircle2 className="h-3 w-3" />
                                  Current
                                </span>
                              )}
                            </div>
                            {inv.creditOverrideReason && (
                              <p className="mt-1.5 flex items-start gap-1 rounded bg-[#FFFBEB] px-2 py-1 text-[11px] text-[#B45309]">
                                <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                                <span>Override: {inv.creditOverrideReason}</span>
                              </p>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

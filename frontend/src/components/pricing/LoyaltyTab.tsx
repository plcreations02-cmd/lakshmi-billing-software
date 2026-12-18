'use client';

import { Badge, Button, Card } from '@pl/ui';
import {
  Award,
  CheckCircle2,
  History,
  Loader2,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  adjustCustomerLoyalty,
  formatINRDisplay,
  getLoyaltySettings,
  listLoyaltyCustomers,
  listLoyaltyTransactions,
  updateLoyaltySettings,
  type LoyaltyCustomerSummary,
  type LoyaltyEarnTrigger,
  type LoyaltyTransactionRecord,
} from '@/lib/api-client';

export interface LoyaltyTabProps {
  isAuthenticated: boolean;
  onError: (msg: string | null) => void;
  onNotice: (msg: string | null) => void;
}

export function LoyaltyTab({
  isAuthenticated,
  onError,
  onNotice,
}: LoyaltyTabProps) {
  const [loading, setLoading] = useState(false);

  // Settings
  const [isEnabled, setIsEnabled] = useState(false);
  const [earnAmountPerPoint, setEarnAmountPerPoint] = useState('100');
  const [pointsPerUnit, setPointsPerUnit] = useState('1');
  const [pointValueInCurrency, setPointValueInCurrency] = useState('1');
  const [minRedemptionPoints, setMinRedemptionPoints] = useState('10');
  const [maxRedemptionPerInvoicePoints, setMaxRedemptionPerInvoicePoints] =
    useState('');
  const [earnTrigger, setEarnTrigger] =
    useState<LoyaltyEarnTrigger>('PAID_ONLY');
  const [pointsExpiryDays, setPointsExpiryDays] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);

  // Customers & Transactions
  const [customers, setCustomers] = useState<LoyaltyCustomerSummary[]>([]);
  const [transactions, setTransactions] = useState<LoyaltyTransactionRecord[]>(
    [],
  );
  const [customerSearch, setCustomerSearch] = useState('');

  // Manual Adjustment Modal
  const [adjustTarget, setAdjustTarget] =
    useState<LoyaltyCustomerSummary | null>(null);
  const [adjustDelta, setAdjustDelta] = useState('100');
  const [adjustReason, setAdjustReason] = useState('');
  const [savingAdjust, setSavingAdjust] = useState(false);

  const loadData = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    try {
      const [settings, custResp, txResp] = await Promise.all([
        getLoyaltySettings().catch(() => null),
        listLoyaltyCustomers({
          search: customerSearch.trim() || undefined,
          limit: 100,
        }).catch(() => ({ items: [] as LoyaltyCustomerSummary[], total: 0 })),
        listLoyaltyTransactions({ limit: 50 }).catch(() => ({
          items: [] as LoyaltyTransactionRecord[],
          total: 0,
        })),
      ]);

      if (settings) {
        setIsEnabled(Boolean(settings.isEnabled));
        setEarnAmountPerPoint(String(settings.earnAmountPerPoint ?? '100'));
        setPointsPerUnit(String(settings.pointsPerUnit ?? 1));
        setPointValueInCurrency(String(settings.pointValueInCurrency ?? '1'));
        setMinRedemptionPoints(String(settings.minRedemptionPoints ?? 10));
        setMaxRedemptionPerInvoicePoints(
          settings.maxRedemptionPerInvoicePoints != null
            ? String(settings.maxRedemptionPerInvoicePoints)
            : '',
        );
        setEarnTrigger(settings.earnTrigger ?? 'PAID_ONLY');
        setPointsExpiryDays(
          settings.pointsExpiryDays != null
            ? String(settings.pointsExpiryDays)
            : '',
        );
      }

      setCustomers(custResp.items);
      setTransactions(txResp.items);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to load loyalty data.');
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, customerSearch, onError]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) return;
    onError(null);
    onNotice(null);
    setSavingSettings(true);
    try {
      await updateLoyaltySettings({
        isEnabled,
        earnAmountPerPoint: Number.parseFloat(earnAmountPerPoint) || 100,
        pointsPerUnit: Number.parseInt(pointsPerUnit, 10) || 1,
        pointValueInCurrency: Number.parseFloat(pointValueInCurrency) || 1,
        minRedemptionPoints: Number.parseInt(minRedemptionPoints, 10) || 0,
        maxRedemptionPerInvoicePoints: maxRedemptionPerInvoicePoints.trim()
          ? Number.parseInt(maxRedemptionPerInvoicePoints, 10)
          : null,
        earnTrigger,
        pointsExpiryDays: pointsExpiryDays.trim()
          ? Number.parseInt(pointsExpiryDays, 10)
          : null,
      });
      onNotice('Saved loyalty program settings.');
      await loadData();
    } catch (err) {
      onError(
        err instanceof Error ? err.message : 'Failed to save loyalty settings.',
      );
    } finally {
      setSavingSettings(false);
    }
  };

  const handleAdjustSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    const delta = Number.parseInt(adjustDelta, 10);
    if (!Number.isFinite(delta) || delta === 0) {
      onError('Enter a non-zero integer points adjustment.');
      return;
    }
    if (!adjustReason.trim()) {
      onError('A reason is required for manual points adjustments.');
      return;
    }
    onError(null);
    onNotice(null);
    setSavingAdjust(true);
    try {
      await adjustCustomerLoyalty(adjustTarget.partyId, {
        pointsDelta: delta,
        reason: adjustReason.trim(),
      });
      onNotice(
        `Adjusted ${adjustTarget.name}'s loyalty points by ${delta > 0 ? `+${delta}` : delta}.`,
      );
      setAdjustTarget(null);
      setAdjustReason('');
      await loadData();
    } catch (err) {
      onError(
        err instanceof Error ? err.message : 'Failed to adjust loyalty points.',
      );
    } finally {
      setSavingAdjust(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Loyalty Settings */}
      <Card className="border border-[#E5E7EB] bg-white p-5 shadow-xs">
        <div className="mb-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Award className="h-4 w-4 text-[#EA580C]" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Loyalty Program Settings
              </h2>
              <p className="text-xs text-slate-500">
                Configure earn rates, point redemption value, triggers, and
                expiry.
              </p>
            </div>
          </div>
          <label className="flex items-center gap-2 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-3 py-1.5 text-xs font-semibold text-slate-800">
            <input
              type="checkbox"
              checked={isEnabled}
              onChange={(e) => setIsEnabled(e.target.checked)}
              disabled={!isAuthenticated}
              className="h-4 w-4 rounded border-slate-300 text-[#EA580C] focus:ring-[#EA580C]"
            />
            <span>Enable Loyalty Program</span>
          </label>
        </div>

        <form onSubmit={handleSaveSettings} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label
                htmlFor="loy-earn-amt"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Spend per Unit (₹)
              </label>
              <input
                id="loy-earn-amt"
                type="number"
                step="0.01"
                min="1"
                value={earnAmountPerPoint}
                onChange={(e) => setEarnAmountPerPoint(e.target.value)}
                disabled={!isAuthenticated}
                className="tabular-nums w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
              />
            </div>
            <div>
              <label
                htmlFor="loy-pts-per-unit"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Points Earned per Unit
              </label>
              <input
                id="loy-pts-per-unit"
                type="number"
                min="1"
                value={pointsPerUnit}
                onChange={(e) => setPointsPerUnit(e.target.value)}
                disabled={!isAuthenticated}
                className="tabular-nums w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
              />
            </div>
            <div>
              <label
                htmlFor="loy-pt-value"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Point Value (₹ / pt)
              </label>
              <input
                id="loy-pt-value"
                type="number"
                step="0.01"
                min="0.01"
                value={pointValueInCurrency}
                onChange={(e) => setPointValueInCurrency(e.target.value)}
                disabled={!isAuthenticated}
                className="tabular-nums w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
              />
            </div>
            <div>
              <label
                htmlFor="loy-earn-trigger"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Earn Trigger
              </label>
              <select
                id="loy-earn-trigger"
                value={earnTrigger}
                onChange={(e) =>
                  setEarnTrigger(e.target.value as LoyaltyEarnTrigger)
                }
                disabled={!isAuthenticated}
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
              >
                <option value="PAID_ONLY">Paid Only</option>
                <option value="PARTIAL_OR_PAID">Partial or Paid</option>
                <option value="ANY_POSTED">Any Posted Invoice</option>
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label
                htmlFor="loy-min-redeem"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Min Redemption Points
              </label>
              <input
                id="loy-min-redeem"
                type="number"
                min="0"
                value={minRedemptionPoints}
                onChange={(e) => setMinRedemptionPoints(e.target.value)}
                disabled={!isAuthenticated}
                className="tabular-nums w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
              />
            </div>
            <div>
              <label
                htmlFor="loy-max-redeem"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Max Redemption / Invoice (Pts)
              </label>
              <input
                id="loy-max-redeem"
                type="number"
                min="1"
                value={maxRedemptionPerInvoicePoints}
                onChange={(e) => setMaxRedemptionPerInvoicePoints(e.target.value)}
                placeholder="No limit"
                disabled={!isAuthenticated}
                className="tabular-nums w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
              />
            </div>
            <div>
              <label
                htmlFor="loy-expiry-days"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Points Expiry (Days)
              </label>
              <input
                id="loy-expiry-days"
                type="number"
                min="1"
                value={pointsExpiryDays}
                onChange={(e) => setPointsExpiryDays(e.target.value)}
                placeholder="Never expires"
                disabled={!isAuthenticated}
                className="tabular-nums w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
              />
            </div>
          </div>

          <div className="flex justify-end border-t border-[#E5E7EB] pt-3">
            <Button
              type="submit"
              disabled={!isAuthenticated || savingSettings}
              className="bg-[#EA580C] text-white hover:bg-[#C2410C]"
            >
              {savingSettings ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
              )}
              <span>Save Loyalty Settings</span>
            </Button>
          </div>
        </form>
      </Card>

      {/* Customer Loyalty Balances */}
      <Card className="border border-[#E5E7EB] bg-white p-5 shadow-xs">
        <div className="mb-3 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Customer Loyalty Balances
            </h3>
            <p className="text-xs text-slate-500">
              View customer point balances and apply manual adjustments.
            </p>
          </div>
          <input
            type="search"
            value={customerSearch}
            onChange={(e) => setCustomerSearch(e.target.value)}
            placeholder="Search customers..."
            disabled={!isAuthenticated}
            className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none sm:w-56"
          />
        </div>

        {!isAuthenticated ? (
          <div className="rounded-lg border border-dashed border-[#E5E7EB] bg-[#F8FAFC] p-6 text-center text-xs text-slate-500">
            Sign in to view customer loyalty balances.
          </div>
        ) : loading ? (
          <div className="space-y-2">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-10 animate-pulse rounded bg-[#F8FAFC]" />
            ))}
          </div>
        ) : customers.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#E5E7EB] bg-[#F8FAFC] p-6 text-center text-xs text-slate-500">
            No customers found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E7EB] text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="pb-2 pr-3">Customer</th>
                  <th className="pb-2 pr-3">Pricing Tier</th>
                  <th className="pb-2 pr-3 text-right">Points Balance</th>
                  <th className="pb-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {customers.map((c) => (
                  <tr key={c.partyId} className="hover:bg-[#F8FAFC]">
                    <td className="py-2.5 pr-3">
                      <p className="font-semibold text-slate-900">{c.name}</p>
                      <p className="text-[11px] text-slate-500">
                        {c.phone || c.email || '—'}
                      </p>
                    </td>
                    <td className="py-2.5 pr-3">
                      {c.pricingTierName ? (
                        <Badge tone="amber">{c.pricingTierName}</Badge>
                      ) : (
                        <span className="text-slate-400">Standard</span>
                      )}
                    </td>
                    <td className="tabular-nums py-2.5 pr-3 text-right font-bold text-slate-900">
                      {c.loyaltyPointsBalance.toLocaleString('en-IN')} pts
                    </td>
                    <td className="py-2.5 text-right">
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => {
                          setAdjustTarget(c);
                          setAdjustDelta('100');
                          setAdjustReason('');
                        }}
                      >
                        <SlidersHorizontal className="mr-1 h-3 w-3" />
                        <span>Adjust Points</span>
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Loyalty Transaction History */}
      <Card className="border border-[#E5E7EB] bg-white p-5 shadow-xs">
        <div className="mb-3 flex items-center gap-2">
          <History className="h-4 w-4 text-[#EA580C]" />
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Loyalty Transaction History
            </h3>
            <p className="text-xs text-slate-500">
              Audit trail of earned, redeemed, reversed, and manually adjusted
              points.
            </p>
          </div>
        </div>

        {!isAuthenticated ? (
          <div className="rounded-lg border border-dashed border-[#E5E7EB] bg-[#F8FAFC] p-6 text-center text-xs text-slate-500">
            Sign in to view loyalty transaction history.
          </div>
        ) : transactions.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[#E5E7EB] bg-[#F8FAFC] p-6 text-center text-xs text-slate-500">
            No loyalty transactions recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E7EB] text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="pb-2 pr-3">Date</th>
                  <th className="pb-2 pr-3">Customer</th>
                  <th className="pb-2 pr-3">Type</th>
                  <th className="pb-2 pr-3 text-right">Points</th>
                  <th className="pb-2 pr-3 text-right">Balance After</th>
                  <th className="pb-2 pr-3 text-right">Value</th>
                  <th className="pb-2">Reason / Invoice</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {transactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-[#F8FAFC]">
                    <td className="py-2 pr-3 text-slate-600">
                      {new Date(tx.createdAt).toLocaleDateString('en-IN')}
                    </td>
                    <td className="py-2 pr-3 font-medium text-slate-900">
                      {tx.partyName ?? tx.partyId}
                    </td>
                    <td className="py-2 pr-3">
                      <Badge
                        tone={
                          tx.type === 'EARN'
                            ? 'green'
                            : tx.type === 'REDEEM'
                              ? 'amber'
                              : 'neutral'
                        }
                      >
                        {tx.type}
                      </Badge>
                    </td>
                    <td
                      className={`tabular-nums py-2 pr-3 text-right font-semibold ${
                        tx.points >= 0 ? 'text-[#15803D]' : 'text-[#B91C1C]'
                      }`}
                    >
                      {tx.points > 0 ? `+${tx.points}` : tx.points}
                    </td>
                    <td className="tabular-nums py-2 pr-3 text-right text-slate-700">
                      {tx.balanceAfter}
                    </td>
                    <td className="tabular-nums py-2 pr-3 text-right text-slate-700">
                      {formatINRDisplay(tx.monetaryValue)}
                    </td>
                    <td className="py-2 text-slate-600">
                      {tx.reason || tx.invoiceNumber || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Manual Points Adjustment Modal */}
      {adjustTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Adjust customer loyalty points"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <Card className="w-full max-w-md border border-[#E5E7EB] bg-white p-5 shadow-xl">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Adjust Points — {adjustTarget.name}
              </h3>
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                aria-label="Close adjustment modal"
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mb-3 text-xs text-slate-500">
              Current balance:{' '}
              <strong className="text-slate-900">
                {adjustTarget.loyaltyPointsBalance} pts
              </strong>
            </p>
            <form onSubmit={handleAdjustSubmit} className="space-y-3">
              <div>
                <label
                  htmlFor="adjust-delta"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Points Delta (+ to grant, - to deduct)
                </label>
                <input
                  id="adjust-delta"
                  type="number"
                  step="1"
                  value={adjustDelta}
                  onChange={(e) => setAdjustDelta(e.target.value)}
                  className="tabular-nums w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="adjust-reason"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Reason (Required)
                </label>
                <input
                  id="adjust-reason"
                  type="text"
                  required
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  placeholder="e.g. Welcome bonus / Goodwill adjustment"
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setAdjustTarget(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={savingAdjust}
                  className="bg-[#EA580C] text-white hover:bg-[#C2410C]"
                >
                  {savingAdjust && (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  )}
                  <span>Apply Adjustment</span>
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}
    </div>
  );
}

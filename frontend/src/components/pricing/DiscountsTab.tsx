'use client';

import { Badge, Button, Card } from '@pl/ui';
import {
  CheckCircle2,
  Edit3,
  Loader2,
  Percent,
  Plus,
  Power,
  ShieldCheck,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  activateDiscountRule,
  createDiscountRule,
  deactivateDiscountRule,
  formatINRDisplay,
  getDiscountSettings,
  listDiscountRules,
  listParties,
  listPricingTiers,
  listProducts,
  updateDiscountRule,
  updateDiscountSettings,
  type DiscountRuleRecord,
  type DiscountScope,
  type DiscountValueType,
  type PartyRecord,
  type PricingTierRecord,
  type ProductRecord,
} from '@/lib/api-client';

export interface DiscountsTabProps {
  isAuthenticated: boolean;
  onError: (msg: string | null) => void;
  onNotice: (msg: string | null) => void;
}

const SCOPE_LABELS: Record<DiscountScope, string> = {
  PRODUCT: 'Product',
  INVOICE: 'Invoice',
  CUSTOMER: 'Customer',
  TIER: 'Pricing Tier',
  BUSINESS_DEFAULT: 'Business Default',
};

function toDateInputValue(iso: string | null | undefined): string {
  if (!iso) return '';
  return iso.slice(0, 10);
}

export function DiscountsTab({
  isAuthenticated,
  onError,
  onNotice,
}: DiscountsTabProps) {
  const [loading, setLoading] = useState(false);

  // Business discount settings
  const [defaultDiscountType, setDefaultDiscountType] =
    useState<DiscountValueType>('PERCENTAGE');
  const [minDiscountPercent, setMinDiscountPercent] = useState('0');
  const [maxDiscountPercent, setMaxDiscountPercent] = useState('50');
  const [allowManualOverride, setAllowManualOverride] = useState(true);
  const [allowStaffDiscounts, setAllowStaffDiscounts] = useState(false);
  const [staffMaxDiscountPercent, setStaffMaxDiscountPercent] = useState('10');
  const [savingSettings, setSavingSettings] = useState(false);

  // Rules & lookup data
  const [rules, setRules] = useState<DiscountRuleRecord[]>([]);
  const [tiers, setTiers] = useState<PricingTierRecord[]>([]);
  const [customers, setCustomers] = useState<PartyRecord[]>([]);
  const [products, setProducts] = useState<ProductRecord[]>([]);

  // Rule CRUD form
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [ruleName, setRuleName] = useState('');
  const [ruleCode, setRuleCode] = useState('');
  const [ruleScope, setRuleScope] = useState<DiscountScope>('INVOICE');
  const [ruleValueType, setRuleValueType] =
    useState<DiscountValueType>('PERCENTAGE');
  const [ruleValue, setRuleValue] = useState('10');
  const [ruleMinOrder, setRuleMinOrder] = useState('');
  const [ruleMaxDiscountAmt, setRuleMaxDiscountAmt] = useState('');
  const [ruleProductId, setRuleProductId] = useState('');
  const [rulePartyId, setRulePartyId] = useState('');
  const [ruleTierId, setRuleTierId] = useState('');
  const [ruleEffectiveFrom, setRuleEffectiveFrom] = useState('');
  const [ruleEffectiveTo, setRuleEffectiveTo] = useState('');
  const [ruleReason, setRuleReason] = useState('');
  const [savingRule, setSavingRule] = useState(false);

  const loadData = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    try {
      const [settings, ruleList, tierList, custResp, prodResp] =
        await Promise.all([
          getDiscountSettings().catch(() => null),
          listDiscountRules().catch(() => []),
          listPricingTiers().catch(() => []),
          listParties({ type: 'CUSTOMER', limit: 100 }).catch(() => ({
            items: [] as PartyRecord[],
          })),
          listProducts({ isActive: true, limit: 100 }).catch(() => ({
            items: [] as ProductRecord[],
          })),
        ]);

      if (settings) {
        setDefaultDiscountType(settings.defaultDiscountType);
        setMinDiscountPercent(String(settings.minDiscountPercent ?? '0'));
        setMaxDiscountPercent(String(settings.maxDiscountPercent ?? '50'));
        setAllowManualOverride(Boolean(settings.allowManualOverride));
        setAllowStaffDiscounts(Boolean(settings.allowStaffDiscounts));
        setStaffMaxDiscountPercent(
          String(settings.staffMaxDiscountPercent ?? '10'),
        );
      }
      setRules(ruleList);
      setTiers(tierList);
      setCustomers(custResp.items);
      setProducts(prodResp.items);
    } catch (err) {
      onError(
        err instanceof Error ? err.message : 'Failed to load discount settings.',
      );
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, onError]);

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
      await updateDiscountSettings({
        defaultDiscountType,
        minDiscountPercent: Number.parseFloat(minDiscountPercent) || 0,
        maxDiscountPercent: Number.parseFloat(maxDiscountPercent) || 0,
        allowManualOverride,
        allowStaffDiscounts,
        staffMaxDiscountPercent: Number.parseFloat(staffMaxDiscountPercent) || 0,
      });
      onNotice('Saved business discount settings.');
      await loadData();
    } catch (err) {
      onError(
        err instanceof Error ? err.message : 'Failed to update discount settings.',
      );
    } finally {
      setSavingSettings(false);
    }
  };

  const resetRuleForm = () => {
    setEditingRuleId(null);
    setRuleName('');
    setRuleCode('');
    setRuleScope('INVOICE');
    setRuleValueType('PERCENTAGE');
    setRuleValue('10');
    setRuleMinOrder('');
    setRuleMaxDiscountAmt('');
    setRuleProductId('');
    setRulePartyId('');
    setRuleTierId('');
    setRuleEffectiveFrom('');
    setRuleEffectiveTo('');
    setRuleReason('');
  };

  const startEditRule = (rule: DiscountRuleRecord) => {
    setEditingRuleId(rule.id);
    setRuleName(rule.name);
    setRuleCode(rule.code ?? '');
    setRuleScope(rule.scope);
    setRuleValueType(rule.valueType);
    setRuleValue(String(rule.value));
    setRuleMinOrder(rule.minOrderAmount ? String(rule.minOrderAmount) : '');
    setRuleMaxDiscountAmt(
      rule.maxDiscountAmount ? String(rule.maxDiscountAmount) : '',
    );
    setRuleProductId(rule.productId ?? '');
    setRulePartyId(rule.partyId ?? '');
    setRuleTierId(rule.tierId ?? '');
    setRuleEffectiveFrom(toDateInputValue(rule.effectiveFrom));
    setRuleEffectiveTo(toDateInputValue(rule.effectiveTo));
    setRuleReason(rule.reason ?? '');
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) return;
    if (!ruleName.trim()) {
      onError('Discount rule name is required.');
      return;
    }
    onError(null);
    onNotice(null);
    setSavingRule(true);
    try {
      const payload = {
        name: ruleName.trim(),
        code: ruleCode.trim() || null,
        scope: ruleScope,
        valueType: ruleValueType,
        value: Number.parseFloat(ruleValue) || 0,
        minOrderAmount: ruleMinOrder ? Number.parseFloat(ruleMinOrder) : null,
        maxDiscountAmount: ruleMaxDiscountAmt
          ? Number.parseFloat(ruleMaxDiscountAmt)
          : null,
        productId: ruleScope === 'PRODUCT' ? ruleProductId || null : null,
        partyId: ruleScope === 'CUSTOMER' ? rulePartyId || null : null,
        tierId: ruleScope === 'TIER' ? ruleTierId || null : null,
        effectiveFrom: ruleEffectiveFrom
          ? new Date(ruleEffectiveFrom).toISOString()
          : null,
        effectiveTo: ruleEffectiveTo
          ? new Date(ruleEffectiveTo).toISOString()
          : null,
        reason: ruleReason.trim() || null,
      };
      if (editingRuleId) {
        await updateDiscountRule(editingRuleId, payload);
        onNotice(`Updated discount rule "${payload.name}".`);
      } else {
        await createDiscountRule(payload);
        onNotice(`Created discount rule "${payload.name}".`);
      }
      resetRuleForm();
      await loadData();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save discount rule.');
    } finally {
      setSavingRule(false);
    }
  };

  const handleToggleRuleActive = async (rule: DiscountRuleRecord) => {
    if (!isAuthenticated) return;
    onError(null);
    onNotice(null);
    try {
      if (rule.isActive) {
        await deactivateDiscountRule(rule.id);
        onNotice(`Deactivated rule "${rule.name}".`);
      } else {
        await activateDiscountRule(rule.id);
        onNotice(`Activated rule "${rule.name}".`);
      }
      await loadData();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to update rule status.');
    }
  };

  return (
    <div className="space-y-4">
      {/* Business Discount Settings */}
      <Card className="border border-[#E5E7EB] bg-white p-5 shadow-xs">
        <div className="mb-4 flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[#EA580C]" />
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Business Discount Settings
            </h2>
            <p className="text-xs text-slate-500">
              Configure default discount types, percentage caps, and staff override
              permissions.
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveSettings} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label
                htmlFor="disc-default-type"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Default Discount Type
              </label>
              <select
                id="disc-default-type"
                value={defaultDiscountType}
                onChange={(e) =>
                  setDefaultDiscountType(e.target.value as DiscountValueType)
                }
                disabled={!isAuthenticated}
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
              >
                <option value="PERCENTAGE">Percentage (%)</option>
                <option value="FIXED">Fixed Amount (₹)</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="disc-min-pct"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Min Discount (%)
              </label>
              <input
                id="disc-min-pct"
                type="number"
                step="0.01"
                min="0"
                max="100"
                value={minDiscountPercent}
                onChange={(e) => setMinDiscountPercent(e.target.value)}
                disabled={!isAuthenticated}
                className="tabular-nums w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
              />
            </div>
            <div>
              <label
                htmlFor="disc-max-pct"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Max Discount (%)
              </label>
              <input
                id="disc-max-pct"
                type="number"
                step="0.01"
                min="0"
                max="100"
                value={maxDiscountPercent}
                onChange={(e) => setMaxDiscountPercent(e.target.value)}
                disabled={!isAuthenticated}
                className="tabular-nums w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
              />
            </div>
            <div>
              <label
                htmlFor="disc-staff-max"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Staff Max Discount (%)
              </label>
              <input
                id="disc-staff-max"
                type="number"
                step="0.01"
                min="0"
                max="100"
                value={staffMaxDiscountPercent}
                onChange={(e) => setStaffMaxDiscountPercent(e.target.value)}
                disabled={!isAuthenticated}
                className="tabular-nums w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#E5E7EB] pt-3">
            <div className="flex flex-wrap gap-5">
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={allowManualOverride}
                  onChange={(e) => setAllowManualOverride(e.target.checked)}
                  disabled={!isAuthenticated}
                  className="h-4 w-4 rounded border-slate-300 text-[#EA580C] focus:ring-[#EA580C]"
                />
                <span>Allow Manual Discount Override</span>
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={allowStaffDiscounts}
                  onChange={(e) => setAllowStaffDiscounts(e.target.checked)}
                  disabled={!isAuthenticated}
                  className="h-4 w-4 rounded border-slate-300 text-[#EA580C] focus:ring-[#EA580C]"
                />
                <span>Allow Staff Discounts</span>
              </label>
            </div>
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
              <span>Save Discount Settings</span>
            </Button>
          </div>
        </form>
      </Card>

      {/* Discount Rules CRUD */}
      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="border border-[#E5E7EB] bg-white p-5 shadow-xs lg:col-span-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Percent className="h-4 w-4 text-[#EA580C]" />
              <h3 className="text-sm font-semibold text-slate-900">
                {editingRuleId ? 'Edit Discount Rule' : 'Create Discount Rule'}
              </h3>
            </div>
            {editingRuleId && (
              <button
                type="button"
                onClick={resetRuleForm}
                className="text-xs font-medium text-slate-500 hover:text-slate-800"
              >
                Cancel Edit
              </button>
            )}
          </div>

          <form onSubmit={handleSaveRule} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="rule-name"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Rule Name
                </label>
                <input
                  id="rule-name"
                  type="text"
                  value={ruleName}
                  onChange={(e) => setRuleName(e.target.value)}
                  placeholder="e.g. Festive 10% Off"
                  disabled={!isAuthenticated}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
                />
              </div>
              <div>
                <label
                  htmlFor="rule-code"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Promo Code (Optional)
                </label>
                <input
                  id="rule-code"
                  type="text"
                  value={ruleCode}
                  onChange={(e) => setRuleCode(e.target.value)}
                  placeholder="FESTIVE10"
                  disabled={!isAuthenticated}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label
                  htmlFor="rule-scope"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Scope
                </label>
                <select
                  id="rule-scope"
                  value={ruleScope}
                  onChange={(e) => setRuleScope(e.target.value as DiscountScope)}
                  disabled={!isAuthenticated}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
                >
                  <option value="INVOICE">Invoice</option>
                  <option value="PRODUCT">Product</option>
                  <option value="CUSTOMER">Customer</option>
                  <option value="TIER">Pricing Tier</option>
                  <option value="BUSINESS_DEFAULT">Business Default</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="rule-type"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Type
                </label>
                <select
                  id="rule-type"
                  value={ruleValueType}
                  onChange={(e) =>
                    setRuleValueType(e.target.value as DiscountValueType)
                  }
                  disabled={!isAuthenticated}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
                >
                  <option value="PERCENTAGE">%</option>
                  <option value="FIXED">Fixed ₹</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="rule-value"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Value
                </label>
                <input
                  id="rule-value"
                  type="number"
                  step="0.01"
                  min="0"
                  value={ruleValue}
                  onChange={(e) => setRuleValue(e.target.value)}
                  disabled={!isAuthenticated}
                  className="tabular-nums w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
                />
              </div>
            </div>

            {ruleScope === 'PRODUCT' && (
              <div>
                <label
                  htmlFor="rule-product"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Target Product
                </label>
                <select
                  id="rule-product"
                  value={ruleProductId}
                  onChange={(e) => setRuleProductId(e.target.value)}
                  disabled={!isAuthenticated}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
                >
                  <option value="">Select product...</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {ruleScope === 'CUSTOMER' && (
              <div>
                <label
                  htmlFor="rule-customer"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Target Customer
                </label>
                <select
                  id="rule-customer"
                  value={rulePartyId}
                  onChange={(e) => setRulePartyId(e.target.value)}
                  disabled={!isAuthenticated}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
                >
                  <option value="">Select customer...</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {ruleScope === 'TIER' && (
              <div>
                <label
                  htmlFor="rule-tier"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Target Pricing Tier
                </label>
                <select
                  id="rule-tier"
                  value={ruleTierId}
                  onChange={(e) => setRuleTierId(e.target.value)}
                  disabled={!isAuthenticated}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
                >
                  <option value="">Select pricing tier...</option>
                  {tiers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="rule-min-order"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Min Order (₹)
                </label>
                <input
                  id="rule-min-order"
                  type="number"
                  step="0.01"
                  min="0"
                  value={ruleMinOrder}
                  onChange={(e) => setRuleMinOrder(e.target.value)}
                  placeholder="Optional"
                  disabled={!isAuthenticated}
                  className="tabular-nums w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
                />
              </div>
              <div>
                <label
                  htmlFor="rule-max-amt"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Max Discount Cap (₹)
                </label>
                <input
                  id="rule-max-amt"
                  type="number"
                  step="0.01"
                  min="0"
                  value={ruleMaxDiscountAmt}
                  onChange={(e) => setRuleMaxDiscountAmt(e.target.value)}
                  placeholder="Optional"
                  disabled={!isAuthenticated}
                  className="tabular-nums w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="rule-eff-from"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Effective From
                </label>
                <input
                  id="rule-eff-from"
                  type="date"
                  value={ruleEffectiveFrom}
                  onChange={(e) => setRuleEffectiveFrom(e.target.value)}
                  disabled={!isAuthenticated}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
                />
              </div>
              <div>
                <label
                  htmlFor="rule-eff-to"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Expiry Date
                </label>
                <input
                  id="rule-eff-to"
                  type="date"
                  value={ruleEffectiveTo}
                  onChange={(e) => setRuleEffectiveTo(e.target.value)}
                  disabled={!isAuthenticated}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="rule-reason"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Default Reason / Note (Optional)
              </label>
              <input
                id="rule-reason"
                type="text"
                value={ruleReason}
                onChange={(e) => setRuleReason(e.target.value)}
                placeholder="e.g. Seasonal promotion"
                disabled={!isAuthenticated}
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
              />
            </div>

            <Button
              type="submit"
              disabled={!isAuthenticated || savingRule}
              className="w-full bg-[#EA580C] text-white hover:bg-[#C2410C]"
            >
              {savingRule ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="mr-1.5 h-3.5 w-3.5" />
              )}
              <span>{editingRuleId ? 'Update Discount Rule' : 'Create Discount Rule'}</span>
            </Button>
          </form>
        </Card>

        <Card className="border border-[#E5E7EB] bg-white p-5 shadow-xs lg:col-span-7">
          <div className="mb-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Discount Rules ({rules.length})
            </h3>
            <p className="text-xs text-slate-500">
              Configured promotional and customer-specific discount rules.
            </p>
          </div>

          {!isAuthenticated ? (
            <div className="rounded-lg border border-dashed border-[#E5E7EB] bg-[#F8FAFC] p-6 text-center text-xs text-slate-500">
              Sign in to view and manage discount rules.
            </div>
          ) : loading ? (
            <div className="space-y-2">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-12 animate-pulse rounded bg-[#F8FAFC]" />
              ))}
            </div>
          ) : rules.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#E5E7EB] bg-[#F8FAFC] p-6 text-center text-xs text-slate-500">
              No discount rules configured yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E5E7EB] text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <th className="pb-2 pr-3">Rule</th>
                    <th className="pb-2 pr-3">Scope</th>
                    <th className="pb-2 pr-3 text-right">Value</th>
                    <th className="pb-2 pr-3">Status</th>
                    <th className="pb-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB]">
                  {rules.map((rule) => (
                    <tr key={rule.id} className="hover:bg-[#F8FAFC]">
                      <td className="py-2.5 pr-3">
                        <p className="font-semibold text-slate-900">{rule.name}</p>
                        <p className="text-[11px] text-slate-500">
                          {rule.code ? `Code: ${rule.code}` : 'Auto / Selectable'}
                          {rule.minOrderAmount
                            ? ` · Min ${formatINRDisplay(rule.minOrderAmount)}`
                            : ''}
                        </p>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-700">
                        {SCOPE_LABELS[rule.scope]}
                      </td>
                      <td className="tabular-nums py-2.5 pr-3 text-right font-semibold text-slate-900">
                        {rule.valueType === 'PERCENTAGE'
                          ? `${rule.value}%`
                          : formatINRDisplay(rule.value)}
                      </td>
                      <td className="py-2.5 pr-3">
                        <Badge tone={rule.isActive ? 'green' : 'neutral'}>
                          {rule.isActive ? 'Active' : 'Inactive'}
                        </Badge>
                      </td>
                      <td className="py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => startEditRule(rule)}
                            aria-label={`Edit ${rule.name}`}
                            className="rounded border border-[#E5E7EB] bg-white p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleRuleActive(rule)}
                            aria-label={
                              rule.isActive
                                ? `Deactivate ${rule.name}`
                                : `Activate ${rule.name}`
                            }
                            className="rounded border border-[#E5E7EB] bg-white p-1.5 text-slate-600 hover:bg-slate-50 hover:text-[#EA580C]"
                          >
                            <Power className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

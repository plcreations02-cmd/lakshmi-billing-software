'use client';

import { Badge, Button, Card } from '@pl/ui';
import {
  CheckCircle2,
  Edit3,
  Loader2,
  Plus,
  Power,
  Tag,
  UserCheck,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  activatePricingTier,
  assignCustomerTier,
  createPricingTier,
  deactivatePricingTier,
  formatINRDisplay,
  getPricingTier,
  listParties,
  listPricingTiers,
  listProducts,
  updatePricingTier,
  upsertCustomerProductPrice,
  upsertTierProductPrice,
  type PartyRecord,
  type PricingAdjustmentType,
  type PricingTierRecord,
  type ProductRecord,
} from '@/lib/api-client';

export interface PricingTiersTabProps {
  isAuthenticated: boolean;
  onError: (msg: string | null) => void;
  onNotice: (msg: string | null) => void;
}

const ADJUSTMENT_LABELS: Record<PricingAdjustmentType, string> = {
  PERCENTAGE_DISCOUNT: '% Discount',
  FIXED_DISCOUNT: 'Fixed ₹ Discount',
  FIXED_PRICE: 'Fixed ₹ Price',
};

function toDateInputValue(iso: string | null | undefined): string {
  if (!iso) return '';
  return iso.slice(0, 10);
}

export function PricingTiersTab({
  isAuthenticated,
  onError,
  onNotice,
}: PricingTiersTabProps) {
  const [loading, setLoading] = useState(false);
  const [tiers, setTiers] = useState<PricingTierRecord[]>([]);
  const [customers, setCustomers] = useState<PartyRecord[]>([]);
  const [products, setProducts] = useState<ProductRecord[]>([]);

  // Tier create/edit form
  const [editingTierId, setEditingTierId] = useState<string | null>(null);
  const [tierName, setTierName] = useState('');
  const [tierDescription, setTierDescription] = useState('');
  const [tierAdjType, setTierAdjType] =
    useState<PricingAdjustmentType>('PERCENTAGE_DISCOUNT');
  const [tierAdjValue, setTierAdjValue] = useState('10');
  const [tierEffectiveFrom, setTierEffectiveFrom] = useState('');
  const [tierEffectiveTo, setTierEffectiveTo] = useState('');
  const [tierIsDefault, setTierIsDefault] = useState(false);
  const [savingTier, setSavingTier] = useState(false);

  // Selected tier detail (for product prices)
  const [selectedTierId, setSelectedTierId] = useState<string>('');
  const [selectedTierDetail, setSelectedTierDetail] =
    useState<PricingTierRecord | null>(null);

  // Tier product price form
  const [tpProductId, setTpProductId] = useState('');
  const [tpAdjType, setTpAdjType] =
    useState<PricingAdjustmentType>('FIXED_PRICE');
  const [tpCustomPrice, setTpCustomPrice] = useState('');
  const [tpAdjValue, setTpAdjValue] = useState('0');
  const [tpEffectiveFrom, setTpEffectiveFrom] = useState('');
  const [tpEffectiveTo, setTpEffectiveTo] = useState('');
  const [savingTp, setSavingTp] = useState(false);

  // Assign customer to tier form
  const [assignPartyId, setAssignPartyId] = useState('');
  const [assignTierId, setAssignTierId] = useState('');
  const [savingAssign, setSavingAssign] = useState(false);

  // Customer-specific product price form
  const [cpPartyId, setCpPartyId] = useState('');
  const [cpProductId, setCpProductId] = useState('');
  const [cpCustomPrice, setCpCustomPrice] = useState('');
  const [cpEffectiveFrom, setCpEffectiveFrom] = useState('');
  const [cpEffectiveTo, setCpEffectiveTo] = useState('');
  const [savingCp, setSavingCp] = useState(false);

  const loadData = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    try {
      const [tierList, custResp, prodResp] = await Promise.all([
        listPricingTiers().catch(() => []),
        listParties({ type: 'CUSTOMER', limit: 100 }).catch(() => ({
          items: [] as PartyRecord[],
        })),
        listProducts({ isActive: true, limit: 100 }).catch(() => ({
          items: [] as ProductRecord[],
        })),
      ]);
      setTiers(tierList);
      setCustomers(custResp.items);
      setProducts(prodResp.items);
      if (tierList.length > 0 && !selectedTierId) {
        setSelectedTierId(tierList[0].id);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to load pricing tiers.');
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, onError, selectedTierId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!isAuthenticated || !selectedTierId) {
      setSelectedTierDetail(null);
      return;
    }
    let cancelled = false;
    void getPricingTier(selectedTierId)
      .then((detail) => {
        if (!cancelled) setSelectedTierDetail(detail);
      })
      .catch(() => {
        if (!cancelled) setSelectedTierDetail(null);
      });
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, selectedTierId]);

  const resetTierForm = () => {
    setEditingTierId(null);
    setTierName('');
    setTierDescription('');
    setTierAdjType('PERCENTAGE_DISCOUNT');
    setTierAdjValue('10');
    setTierEffectiveFrom('');
    setTierEffectiveTo('');
    setTierIsDefault(false);
  };

  const startEditTier = (tier: PricingTierRecord) => {
    setEditingTierId(tier.id);
    setTierName(tier.name);
    setTierDescription(tier.description ?? '');
    setTierAdjType(tier.adjustmentType);
    setTierAdjValue(String(tier.adjustmentValue ?? '0'));
    setTierEffectiveFrom(toDateInputValue(tier.effectiveFrom));
    setTierEffectiveTo(toDateInputValue(tier.effectiveTo));
    setTierIsDefault(Boolean(tier.isDefault));
  };

  const handleSaveTier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) return;
    if (!tierName.trim()) {
      onError('Tier name is required.');
      return;
    }
    onError(null);
    onNotice(null);
    setSavingTier(true);
    try {
      const payload = {
        name: tierName.trim(),
        description: tierDescription.trim() || null,
        adjustmentType: tierAdjType,
        adjustmentValue: Number.parseFloat(tierAdjValue) || 0,
        effectiveFrom: tierEffectiveFrom
          ? new Date(tierEffectiveFrom).toISOString()
          : null,
        effectiveTo: tierEffectiveTo
          ? new Date(tierEffectiveTo).toISOString()
          : null,
        isDefault: tierIsDefault,
      };
      if (editingTierId) {
        await updatePricingTier(editingTierId, payload);
        onNotice(`Updated pricing tier "${payload.name}".`);
      } else {
        const created = await createPricingTier(payload);
        setSelectedTierId(created.id);
        onNotice(`Created pricing tier "${created.name}".`);
      }
      resetTierForm();
      await loadData();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save pricing tier.');
    } finally {
      setSavingTier(false);
    }
  };

  const handleToggleTierActive = async (tier: PricingTierRecord) => {
    if (!isAuthenticated) return;
    onError(null);
    onNotice(null);
    try {
      if (tier.isActive) {
        await deactivatePricingTier(tier.id);
        onNotice(`Deactivated tier "${tier.name}".`);
      } else {
        await activatePricingTier(tier.id);
        onNotice(`Activated tier "${tier.name}".`);
      }
      await loadData();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to update tier status.');
    }
  };

  const handleSaveTierProductPrice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated || !selectedTierId || !tpProductId) {
      onError('Select both a pricing tier and a product.');
      return;
    }
    onError(null);
    onNotice(null);
    setSavingTp(true);
    try {
      await upsertTierProductPrice(selectedTierId, tpProductId, {
        adjustmentType: tpAdjType,
        customPrice:
          tpAdjType === 'FIXED_PRICE'
            ? Number.parseFloat(tpCustomPrice) || 0
            : null,
        adjustmentValue:
          tpAdjType === 'FIXED_PRICE' ? 0 : Number.parseFloat(tpAdjValue) || 0,
        effectiveFrom: tpEffectiveFrom
          ? new Date(tpEffectiveFrom).toISOString()
          : null,
        effectiveTo: tpEffectiveTo
          ? new Date(tpEffectiveTo).toISOString()
          : null,
        isActive: true,
      });
      onNotice('Saved tier product price override.');
      setTpCustomPrice('');
      const detail = await getPricingTier(selectedTierId);
      setSelectedTierDetail(detail);
    } catch (err) {
      onError(
        err instanceof Error ? err.message : 'Failed to save tier product price.',
      );
    } finally {
      setSavingTp(false);
    }
  };

  const handleAssignCustomerTier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated || !assignPartyId) {
      onError('Select a customer to assign a tier.');
      return;
    }
    onError(null);
    onNotice(null);
    setSavingAssign(true);
    try {
      await assignCustomerTier(assignPartyId, assignTierId || null);
      onNotice(
        assignTierId
          ? 'Assigned customer to pricing tier.'
          : 'Cleared customer pricing tier.',
      );
      await loadData();
    } catch (err) {
      onError(
        err instanceof Error ? err.message : 'Failed to assign customer tier.',
      );
    } finally {
      setSavingAssign(false);
    }
  };

  const handleSaveCustomerProductPrice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated || !cpPartyId || !cpProductId) {
      onError('Select both a customer and a product.');
      return;
    }
    const price = Number.parseFloat(cpCustomPrice);
    if (!Number.isFinite(price) || price < 0) {
      onError('Enter a valid non-negative custom price.');
      return;
    }
    onError(null);
    onNotice(null);
    setSavingCp(true);
    try {
      await upsertCustomerProductPrice(cpPartyId, cpProductId, {
        customPrice: price,
        effectiveFrom: cpEffectiveFrom
          ? new Date(cpEffectiveFrom).toISOString()
          : null,
        effectiveTo: cpEffectiveTo
          ? new Date(cpEffectiveTo).toISOString()
          : null,
        isActive: true,
      });
      onNotice('Saved customer-specific product price.');
      setCpCustomPrice('');
    } catch (err) {
      onError(
        err instanceof Error
          ? err.message
          : 'Failed to save customer product price.',
      );
    } finally {
      setSavingCp(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Create / Edit Pricing Tier + Tier List */}
      <div className="grid gap-4 lg:grid-cols-12">
        <Card className="border border-[#E5E7EB] bg-white p-5 shadow-xs lg:col-span-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Tag className="h-4 w-4 text-[#EA580C]" />
              <h2 className="text-sm font-semibold text-slate-900">
                {editingTierId ? 'Edit Pricing Tier' : 'Create Pricing Tier'}
              </h2>
            </div>
            {editingTierId && (
              <button
                type="button"
                onClick={resetTierForm}
                className="text-xs font-medium text-slate-500 hover:text-slate-800"
              >
                Cancel Edit
              </button>
            )}
          </div>

          <form onSubmit={handleSaveTier} className="space-y-3">
            <div>
              <label
                htmlFor="tier-name"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Tier Name
              </label>
              <input
                id="tier-name"
                type="text"
                value={tierName}
                onChange={(e) => setTierName(e.target.value)}
                placeholder="e.g. Wholesale Gold"
                disabled={!isAuthenticated}
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
              />
            </div>

            <div>
              <label
                htmlFor="tier-description"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Description (Optional)
              </label>
              <input
                id="tier-description"
                type="text"
                value={tierDescription}
                onChange={(e) => setTierDescription(e.target.value)}
                placeholder="e.g. 10% off standard MRP for wholesale buyers"
                disabled={!isAuthenticated}
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="tier-adj-type"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Adjustment Type
                </label>
                <select
                  id="tier-adj-type"
                  value={tierAdjType}
                  onChange={(e) =>
                    setTierAdjType(e.target.value as PricingAdjustmentType)
                  }
                  disabled={!isAuthenticated}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
                >
                  <option value="PERCENTAGE_DISCOUNT">% Discount</option>
                  <option value="FIXED_DISCOUNT">Fixed ₹ Discount</option>
                  <option value="FIXED_PRICE">Fixed ₹ Price</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="tier-adj-value"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Default Value
                </label>
                <input
                  id="tier-adj-value"
                  type="number"
                  step="0.01"
                  min="0"
                  value={tierAdjValue}
                  onChange={(e) => setTierAdjValue(e.target.value)}
                  disabled={!isAuthenticated}
                  className="tabular-nums w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="tier-eff-from"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Effective From
                </label>
                <input
                  id="tier-eff-from"
                  type="date"
                  value={tierEffectiveFrom}
                  onChange={(e) => setTierEffectiveFrom(e.target.value)}
                  disabled={!isAuthenticated}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
                />
              </div>
              <div>
                <label
                  htmlFor="tier-eff-to"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Expiry Date
                </label>
                <input
                  id="tier-eff-to"
                  type="date"
                  value={tierEffectiveTo}
                  onChange={(e) => setTierEffectiveTo(e.target.value)}
                  disabled={!isAuthenticated}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={tierIsDefault}
                onChange={(e) => setTierIsDefault(e.target.checked)}
                disabled={!isAuthenticated}
                className="h-4 w-4 rounded border-slate-300 text-[#EA580C] focus:ring-[#EA580C]"
              />
              <span>Set as default tier for new customers</span>
            </label>

            <Button
              type="submit"
              disabled={!isAuthenticated || savingTier}
              className="w-full bg-[#EA580C] text-white hover:bg-[#C2410C]"
            >
              {savingTier ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="mr-1.5 h-3.5 w-3.5" />
              )}
              <span>{editingTierId ? 'Update Pricing Tier' : 'Create Pricing Tier'}</span>
            </Button>
          </form>
        </Card>

        <Card className="border border-[#E5E7EB] bg-white p-5 shadow-xs lg:col-span-7">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Pricing Tiers ({tiers.length})
              </h2>
              <p className="text-xs text-slate-500">
                Manage wholesale, VIP, and distributor price lists.
              </p>
            </div>
          </div>

          {!isAuthenticated ? (
            <div className="rounded-lg border border-dashed border-[#E5E7EB] bg-[#F8FAFC] p-6 text-center text-xs text-slate-500">
              Sign in to view and manage pricing tiers.
            </div>
          ) : loading ? (
            <div className="space-y-2">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-12 animate-pulse rounded bg-[#F8FAFC]" />
              ))}
            </div>
          ) : tiers.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#E5E7EB] bg-[#F8FAFC] p-6 text-center text-xs text-slate-500">
              No pricing tiers configured yet. Create your first tier on the left.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E5E7EB] text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <th className="pb-2 pr-3">Tier</th>
                    <th className="pb-2 pr-3">Adjustment</th>
                    <th className="pb-2 pr-3">Window</th>
                    <th className="pb-2 pr-3">Status</th>
                    <th className="pb-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB]">
                  {tiers.map((tier) => (
                    <tr
                      key={tier.id}
                      className={`hover:bg-[#F8FAFC] ${
                        selectedTierId === tier.id ? 'bg-[#FFF7ED]/60' : ''
                      }`}
                    >
                      <td className="py-2.5 pr-3">
                        <button
                          type="button"
                          onClick={() => setSelectedTierId(tier.id)}
                          className="text-left font-semibold text-slate-900 hover:text-[#EA580C]"
                        >
                          {tier.name}
                        </button>
                        {tier.description && (
                          <p className="text-[11px] text-slate-500">
                            {tier.description}
                          </p>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-700">
                        <span className="font-medium">
                          {ADJUSTMENT_LABELS[tier.adjustmentType]}
                        </span>{' '}
                        <span className="tabular-nums font-semibold text-slate-900">
                          {tier.adjustmentType === 'PERCENTAGE_DISCOUNT'
                            ? `${tier.adjustmentValue}%`
                            : formatINRDisplay(tier.adjustmentValue)}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-[11px] text-slate-500">
                        {tier.effectiveFrom || tier.effectiveTo
                          ? `${toDateInputValue(tier.effectiveFrom) || 'Now'} → ${
                              toDateInputValue(tier.effectiveTo) || 'No expiry'
                            }`
                          : 'Always active'}
                      </td>
                      <td className="py-2.5 pr-3">
                        <Badge tone={tier.isActive ? 'green' : 'neutral'}>
                          {tier.isActive ? 'Active' : 'Inactive'}
                        </Badge>
                      </td>
                      <td className="py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => startEditTier(tier)}
                            aria-label={`Edit ${tier.name}`}
                            className="rounded border border-[#E5E7EB] bg-white p-1.5 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleTierActive(tier)}
                            aria-label={
                              tier.isActive
                                ? `Deactivate ${tier.name}`
                                : `Activate ${tier.name}`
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

      {/* Assign Customer to Tier + Customer-Specific Product Price */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="border border-[#E5E7EB] bg-white p-5 shadow-xs">
          <div className="mb-3 flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-[#EA580C]" />
            <h3 className="text-sm font-semibold text-slate-900">
              Assign Customer to Pricing Tier
            </h3>
          </div>
          <form onSubmit={handleAssignCustomerTier} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="assign-customer"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Customer
                </label>
                <select
                  id="assign-customer"
                  value={assignPartyId}
                  onChange={(e) => setAssignPartyId(e.target.value)}
                  disabled={!isAuthenticated}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
                >
                  <option value="">Select customer...</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="assign-tier"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Pricing Tier
                </label>
                <select
                  id="assign-tier"
                  value={assignTierId}
                  onChange={(e) => setAssignTierId(e.target.value)}
                  disabled={!isAuthenticated}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
                >
                  <option value="">No Tier (Standard Pricing)</option>
                  {tiers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <Button
              type="submit"
              disabled={!isAuthenticated || savingAssign}
              variant="secondary"
            >
              {savingAssign ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
              )}
              <span>Save Customer Tier</span>
            </Button>
          </form>
        </Card>

        <Card className="border border-[#E5E7EB] bg-white p-5 shadow-xs">
          <h3 className="mb-3 text-sm font-semibold text-slate-900">
            Customer-Specific Product Price Override
          </h3>
          <form onSubmit={handleSaveCustomerProductPrice} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label
                  htmlFor="cp-customer"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Customer
                </label>
                <select
                  id="cp-customer"
                  value={cpPartyId}
                  onChange={(e) => setCpPartyId(e.target.value)}
                  disabled={!isAuthenticated}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
                >
                  <option value="">Select customer...</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="cp-product"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Product
                </label>
                <select
                  id="cp-product"
                  value={cpProductId}
                  onChange={(e) => setCpProductId(e.target.value)}
                  disabled={!isAuthenticated}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
                >
                  <option value="">Select product...</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({formatINRDisplay(p.salePrice)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="cp-price"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Custom Price (₹)
                </label>
                <input
                  id="cp-price"
                  type="number"
                  step="0.01"
                  min="0"
                  value={cpCustomPrice}
                  onChange={(e) => setCpCustomPrice(e.target.value)}
                  disabled={!isAuthenticated}
                  placeholder="0.00"
                  className="tabular-nums w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
                />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <input
                type="date"
                aria-label="Customer product price effective from"
                value={cpEffectiveFrom}
                onChange={(e) => setCpEffectiveFrom(e.target.value)}
                disabled={!isAuthenticated}
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
              />
              <input
                type="date"
                aria-label="Customer product price effective to"
                value={cpEffectiveTo}
                onChange={(e) => setCpEffectiveTo(e.target.value)}
                disabled={!isAuthenticated}
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
              />
            </div>
            <Button
              type="submit"
              disabled={!isAuthenticated || savingCp}
              variant="secondary"
            >
              {savingCp && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              <span>Save Customer Price</span>
            </Button>
          </form>
        </Card>
      </div>

      {/* Tier-Specific Product Prices */}
      <Card className="border border-[#E5E7EB] bg-white p-5 shadow-xs">
        <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Tier-Specific Product Prices
            </h3>
            <p className="text-xs text-slate-500">
              Override individual product prices inside a pricing tier.
            </p>
          </div>
          <select
            aria-label="Select tier for product prices"
            value={selectedTierId}
            onChange={(e) => setSelectedTierId(e.target.value)}
            disabled={!isAuthenticated || tiers.length === 0}
            className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
          >
            {tiers.length === 0 ? (
              <option value="">No tiers available</option>
            ) : (
              tiers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))
            )}
          </select>
        </div>

        <form
          onSubmit={handleSaveTierProductPrice}
          className="mb-4 grid gap-3 rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-3.5 sm:grid-cols-6"
        >
          <div className="sm:col-span-2">
            <label
              htmlFor="tp-product"
              className="mb-1 block text-[11px] font-medium text-slate-600"
            >
              Product
            </label>
            <select
              id="tp-product"
              value={tpProductId}
              onChange={(e) => setTpProductId(e.target.value)}
              disabled={!isAuthenticated}
              className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
            >
              <option value="">Select product...</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({formatINRDisplay(p.salePrice)})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="tp-type"
              className="mb-1 block text-[11px] font-medium text-slate-600"
            >
              Type
            </label>
            <select
              id="tp-type"
              value={tpAdjType}
              onChange={(e) =>
                setTpAdjType(e.target.value as PricingAdjustmentType)
              }
              disabled={!isAuthenticated}
              className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
            >
              <option value="FIXED_PRICE">Fixed ₹ Price</option>
              <option value="PERCENTAGE_DISCOUNT">% Discount</option>
              <option value="FIXED_DISCOUNT">Fixed ₹ Discount</option>
            </select>
          </div>
          <div>
            <label
              htmlFor="tp-value"
              className="mb-1 block text-[11px] font-medium text-slate-600"
            >
              {tpAdjType === 'FIXED_PRICE' ? 'Custom Price (₹)' : 'Value'}
            </label>
            <input
              id="tp-value"
              type="number"
              step="0.01"
              min="0"
              value={tpAdjType === 'FIXED_PRICE' ? tpCustomPrice : tpAdjValue}
              onChange={(e) =>
                tpAdjType === 'FIXED_PRICE'
                  ? setTpCustomPrice(e.target.value)
                  : setTpAdjValue(e.target.value)
              }
              disabled={!isAuthenticated}
              className="tabular-nums w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
            />
          </div>
          <div>
            <label
              htmlFor="tp-from"
              className="mb-1 block text-[11px] font-medium text-slate-600"
            >
              Effective From
            </label>
            <input
              id="tp-from"
              type="date"
              value={tpEffectiveFrom}
              onChange={(e) => setTpEffectiveFrom(e.target.value)}
              disabled={!isAuthenticated}
              className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
            />
          </div>
          <div className="flex items-end">
            <Button
              type="submit"
              disabled={!isAuthenticated || savingTp || !selectedTierId}
              className="w-full bg-[#EA580C] text-white hover:bg-[#C2410C]"
            >
              {savingTp ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : null}
              <span>Save Price</span>
            </Button>
          </div>
        </form>

        {selectedTierDetail?.productPrices &&
        selectedTierDetail.productPrices.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E7EB] text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="pb-2 pr-3">Product</th>
                  <th className="pb-2 pr-3">Type</th>
                  <th className="pb-2 pr-3 text-right">Override</th>
                  <th className="pb-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {selectedTierDetail.productPrices.map((tp) => (
                  <tr key={tp.id}>
                    <td className="py-2 pr-3 font-medium text-slate-900">
                      {tp.product?.name ?? tp.productId}
                    </td>
                    <td className="py-2 pr-3 text-slate-600">
                      {ADJUSTMENT_LABELS[tp.adjustmentType]}
                    </td>
                    <td className="tabular-nums py-2 pr-3 text-right font-semibold text-slate-900">
                      {tp.adjustmentType === 'FIXED_PRICE'
                        ? formatINRDisplay(tp.customPrice ?? '0')
                        : tp.adjustmentType === 'PERCENTAGE_DISCOUNT'
                          ? `${tp.adjustmentValue}%`
                          : formatINRDisplay(tp.adjustmentValue)}
                    </td>
                    <td className="py-2">
                      <Badge tone={tp.isActive ? 'green' : 'neutral'}>
                        {tp.isActive ? 'Active' : 'Inactive'}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-xs text-slate-500">
            No product-specific overrides configured for this tier yet.
          </p>
        )}
      </Card>
    </div>
  );
}

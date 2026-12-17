'use client';

import { Button } from '@pl/ui';
import { AlertCircle, Loader2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  ApiClientError,
  adjustStock,
  createProduct,
  deleteProduct,
  updateProduct,
  type ProductRecord,
  type StockAdjustmentType,
  type WarehouseRecord,
} from '@/lib/api-client';

const MONEY_REGEX = /^-?\d+(\.\d{1,2})?$/;
const QTY_REGEX = /^\d+(\.\d{1,3})?$/;

export function formatQuantityDisplay(value: string | number): string {
  const num = typeof value === 'number' ? value : Number.parseFloat(value);
  if (!Number.isFinite(num)) return '0';
  return Number.isInteger(num) ? String(num) : num.toFixed(3).replace(/\.?0+$/, '');
}

export function toDateInputValue(iso?: string | null): string {
  if (!iso) return '';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toISOString().slice(0, 10);
}

interface ProductFormState {
  sku: string;
  name: string;
  category: string;
  hsnCode: string;
  unit: string;
  salePrice: string;
  purchasePrice: string;
  taxRate: string;
  stockQty: string;
  reorderLevel: string;
  expiryDate: string;
  warehouseId: string;
  batchNumber: string;
  isActive: boolean;
}

function createInitialFormState(
  editingProduct: ProductRecord | null,
  warehouses: WarehouseRecord[],
  defaultWarehouseId?: string,
): ProductFormState {
  if (editingProduct) {
    return {
      sku: editingProduct.sku,
      name: editingProduct.name,
      category: editingProduct.category ?? '',
      hsnCode: editingProduct.hsnCode ?? '',
      unit: editingProduct.unit || 'PCS',
      salePrice: editingProduct.salePrice ?? '0.00',
      purchasePrice: editingProduct.purchasePrice ?? '0.00',
      taxRate: editingProduct.taxRate ?? '0.00',
      stockQty: editingProduct.stockQty ?? '0.000',
      reorderLevel: editingProduct.reorderLevel ?? '0.000',
      expiryDate: toDateInputValue(editingProduct.expiryDate),
      warehouseId:
        editingProduct.inventoryBalances?.[0]?.warehouseId ??
        defaultWarehouseId ??
        warehouses.find((w) => w.isDefault)?.id ??
        warehouses[0]?.id ??
        '',
      batchNumber: editingProduct.inventoryBalances?.[0]?.batchNumber ?? 'DEFAULT',
      isActive: editingProduct.isActive,
    };
  }

  return {
    sku: '',
    name: '',
    category: '',
    hsnCode: '',
    unit: 'PCS',
    salePrice: '',
    purchasePrice: '0.00',
    taxRate: '0.00',
    stockQty: '0.000',
    reorderLevel: '5.000',
    expiryDate: '',
    warehouseId:
      defaultWarehouseId ??
      warehouses.find((w) => w.isDefault)?.id ??
      warehouses[0]?.id ??
      '',
    batchNumber: 'DEFAULT',
    isActive: true,
  };
}

export interface ProductFormModalProps {
  open: boolean;
  editingProduct: ProductRecord | null;
  warehouses: WarehouseRecord[];
  defaultWarehouseId?: string;
  onClose: () => void;
  onSuccess: (product: ProductRecord, isEdit: boolean) => void;
}

export function ProductFormModal({
  open,
  editingProduct,
  warehouses,
  defaultWarehouseId,
  onClose,
  onSuccess,
}: ProductFormModalProps) {
  const [form, setForm] = useState<ProductFormState>(() =>
    createInitialFormState(editingProduct, warehouses, defaultWarehouseId),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setForm(createInitialFormState(editingProduct, warehouses, defaultWarehouseId));
      setErrors({});
      setSubmitError(null);
    }
  }, [open, editingProduct, warehouses, defaultWarehouseId]);

  if (!open) return null;

  const isEdit = Boolean(editingProduct);

  const validate = (): boolean => {
    const nextErrors: Record<string, string> = {};
    if (form.sku.trim().length < 1) {
      nextErrors.sku = 'SKU is required.';
    } else if (form.sku.trim().length > 64) {
      nextErrors.sku = 'SKU must be 64 characters or fewer.';
    }

    if (form.name.trim().length < 2) {
      nextErrors.name = 'Product name must be at least 2 characters.';
    } else if (form.name.trim().length > 150) {
      nextErrors.name = 'Product name must be 150 characters or fewer.';
    }

    if (form.unit.trim().length < 1) {
      nextErrors.unit = 'Unit is required.';
    }

    if (!form.salePrice.trim() || !MONEY_REGEX.test(form.salePrice.trim())) {
      nextErrors.salePrice =
        'Sale price must be a valid decimal amount (up to 2 decimal places).';
    }

    const purchaseVal = form.purchasePrice.trim() || '0.00';
    if (!MONEY_REGEX.test(purchaseVal)) {
      nextErrors.purchasePrice =
        'Purchase price must be a valid decimal amount (up to 2 decimal places).';
    }

    const taxVal = form.taxRate.trim() || '0.00';
    if (!MONEY_REGEX.test(taxVal)) {
      nextErrors.taxRate =
        'Tax rate must be a valid decimal percentage (up to 2 decimal places).';
    }

    if (!isEdit) {
      const stockVal = form.stockQty.trim() || '0.000';
      if (!QTY_REGEX.test(stockVal)) {
        nextErrors.stockQty =
          'Opening stock must be a non-negative number (up to 3 decimal places).';
      }
    }

    const reorderVal = form.reorderLevel.trim() || '0.000';
    if (!QTY_REGEX.test(reorderVal)) {
      nextErrors.reorderLevel =
        'Reorder level must be a non-negative number (up to 3 decimal places).';
    }

    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    if (!validate()) return;

    setSubmitting(true);
    try {
      const expiryIso = form.expiryDate.trim()
        ? `${form.expiryDate.trim()}T00:00:00.000Z`
        : null;

      if (editingProduct) {
        const updated = await updateProduct(editingProduct.id, {
          sku: form.sku.trim(),
          name: form.name.trim(),
          category: form.category.trim() || null,
          hsnCode: form.hsnCode.trim() || null,
          unit: form.unit.trim() || 'PCS',
          salePrice: form.salePrice.trim(),
          purchasePrice: form.purchasePrice.trim() || '0.00',
          taxRate: form.taxRate.trim() || '0.00',
          reorderLevel: form.reorderLevel.trim() || '0.000',
          expiryDate: expiryIso,
          isActive: form.isActive,
        });
        onSuccess(updated, true);
      } else {
        const created = await createProduct({
          sku: form.sku.trim(),
          name: form.name.trim(),
          category: form.category.trim() || null,
          hsnCode: form.hsnCode.trim() || null,
          unit: form.unit.trim() || 'PCS',
          salePrice: form.salePrice.trim(),
          purchasePrice: form.purchasePrice.trim() || '0.00',
          taxRate: form.taxRate.trim() || '0.00',
          stockQty: form.stockQty.trim() || '0.000',
          reorderLevel: form.reorderLevel.trim() || '0.000',
          expiryDate: expiryIso,
          warehouseId: form.warehouseId.trim() || null,
          batchNumber: form.batchNumber.trim() || 'DEFAULT',
          isActive: form.isActive,
        });
        onSuccess(created, false);
      }
    } catch (err) {
      setSubmitError(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to save product. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
      onClick={() => !submitting && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isEdit ? 'Edit Product' : 'Add Product'}
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[#E5E7EB] bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#E5E7EB] px-6 py-4">
          <h2 className="text-sm font-bold text-slate-900">
            {isEdit ? 'Edit Product' : 'Add Product'}
          </h2>
          <button
            type="button"
            onClick={() => !submitting && onClose()}
            aria-label="Close product form"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 px-6 py-5" noValidate>
          {submitError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#DC2626]"
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{submitError}</span>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="product-sku"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                SKU *
              </label>
              <input
                id="product-sku"
                type="text"
                value={form.sku}
                onChange={(e) => setForm((f) => ({ ...f, sku: e.target.value }))}
                placeholder="e.g. SKU-RICE-25KG"
                className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
              />
              {errors.sku && (
                <p className="mt-1 text-[11px] text-[#DC2626]">{errors.sku}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="product-name"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Product Name *
              </label>
              <input
                id="product-name"
                type="text"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="e.g. Sona Masoori Rice 25kg"
                className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
              />
              {errors.name && (
                <p className="mt-1 text-[11px] text-[#DC2626]">{errors.name}</p>
              )}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="product-category"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Category
              </label>
              <input
                id="product-category"
                type="text"
                value={form.category}
                onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                placeholder="e.g. Groceries"
                className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="product-hsn"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                HSN / Barcode
              </label>
              <input
                id="product-hsn"
                type="text"
                value={form.hsnCode}
                onChange={(e) => setForm((f) => ({ ...f, hsnCode: e.target.value }))}
                placeholder="e.g. 100630"
                className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="product-unit"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Unit *
              </label>
              <input
                id="product-unit"
                type="text"
                value={form.unit}
                onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))}
                placeholder="PCS, KG, BAG"
                className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
              />
              {errors.unit && (
                <p className="mt-1 text-[11px] text-[#DC2626]">{errors.unit}</p>
              )}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="product-sale-price"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Sale Price (₹) *
              </label>
              <input
                id="product-sale-price"
                type="text"
                inputMode="decimal"
                value={form.salePrice}
                onChange={(e) => setForm((f) => ({ ...f, salePrice: e.target.value }))}
                placeholder="0.00"
                className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-[#F97316] focus:outline-none"
              />
              {errors.salePrice && (
                <p className="mt-1 text-[11px] text-[#DC2626]">{errors.salePrice}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="product-purchase-price"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Purchase Price (₹)
              </label>
              <input
                id="product-purchase-price"
                type="text"
                inputMode="decimal"
                value={form.purchasePrice}
                onChange={(e) =>
                  setForm((f) => ({ ...f, purchasePrice: e.target.value }))
                }
                placeholder="0.00"
                className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-[#F97316] focus:outline-none"
              />
              {errors.purchasePrice && (
                <p className="mt-1 text-[11px] text-[#DC2626]">{errors.purchasePrice}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="product-tax-rate"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                GST / Tax Rate (%)
              </label>
              <input
                id="product-tax-rate"
                type="text"
                inputMode="decimal"
                value={form.taxRate}
                onChange={(e) => setForm((f) => ({ ...f, taxRate: e.target.value }))}
                placeholder="5.00"
                className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-[#F97316] focus:outline-none"
              />
              {errors.taxRate && (
                <p className="mt-1 text-[11px] text-[#DC2626]">{errors.taxRate}</p>
              )}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            {!isEdit && (
              <div>
                <label
                  htmlFor="product-stock-qty"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Opening Stock Qty
                </label>
                <input
                  id="product-stock-qty"
                  type="text"
                  inputMode="decimal"
                  value={form.stockQty}
                  onChange={(e) => setForm((f) => ({ ...f, stockQty: e.target.value }))}
                  placeholder="0.000"
                  className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-[#F97316] focus:outline-none"
                />
                {errors.stockQty && (
                  <p className="mt-1 text-[11px] text-[#DC2626]">{errors.stockQty}</p>
                )}
              </div>
            )}

            <div>
              <label
                htmlFor="product-reorder-level"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Reorder Level
              </label>
              <input
                id="product-reorder-level"
                type="text"
                inputMode="decimal"
                value={form.reorderLevel}
                onChange={(e) =>
                  setForm((f) => ({ ...f, reorderLevel: e.target.value }))
                }
                placeholder="5.000"
                className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-[#F97316] focus:outline-none"
              />
              {errors.reorderLevel && (
                <p className="mt-1 text-[11px] text-[#DC2626]">{errors.reorderLevel}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="product-expiry-date"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Expiry Date (Optional)
              </label>
              <input
                id="product-expiry-date"
                type="date"
                value={form.expiryDate}
                onChange={(e) => setForm((f) => ({ ...f, expiryDate: e.target.value }))}
                className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
              />
            </div>
          </div>

          {!isEdit && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="product-warehouse"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Initial Warehouse
                </label>
                <select
                  id="product-warehouse"
                  value={form.warehouseId}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, warehouseId: e.target.value }))
                  }
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
                >
                  <option value="">Default Business Warehouse</option>
                  {warehouses.map((wh) => (
                    <option key={wh.id} value={wh.id}>
                      {wh.name} ({wh.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="product-batch"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Batch Number
                </label>
                <input
                  id="product-batch"
                  type="text"
                  value={form.batchNumber}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, batchNumber: e.target.value }))
                  }
                  placeholder="DEFAULT"
                  className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
                />
              </div>
            </div>
          )}

          <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))}
              className="h-4 w-4 rounded border-[#E5E7EB] text-[#F97316] focus:ring-[#F97316]"
            />
            <span>Active product (available for billing &amp; stock updates)</span>
          </label>

          <div className="flex items-center justify-end gap-2 border-t border-[#E5E7EB] pt-4">
            <Button
              type="button"
              variant="secondary"
              disabled={submitting}
              onClick={onClose}
              className="border-[#E5E7EB] bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={submitting}
              className="bg-[#F97316] px-4 py-2 text-xs font-semibold text-white hover:bg-[#EA580C]"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Saving...</span>
                </>
              ) : (
                <span>{isEdit ? 'Save Changes' : 'Create Product'}</span>
              )}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

export interface StockAdjustmentModalProps {
  product: ProductRecord | null;
  warehouses: WarehouseRecord[];
  defaultWarehouseId?: string;
  onClose: () => void;
  onSuccess: (updatedProduct: ProductRecord) => void;
}

export function StockAdjustmentModal({
  product,
  warehouses,
  defaultWarehouseId,
  onClose,
  onSuccess,
}: StockAdjustmentModalProps) {
  const [warehouseId, setWarehouseId] = useState('');
  const [batchNumber, setBatchNumber] = useState('DEFAULT');
  const [adjustmentType, setAdjustmentType] = useState<StockAdjustmentType>('INCREASE');
  const [quantity, setQuantity] = useState('');
  const [reason, setReason] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (product) {
      const initialWh =
        defaultWarehouseId ??
        product.inventoryBalances?.[0]?.warehouseId ??
        warehouses.find((w) => w.isDefault)?.id ??
        warehouses[0]?.id ??
        '';
      setWarehouseId(initialWh);
      setBatchNumber(product.inventoryBalances?.[0]?.batchNumber ?? 'DEFAULT');
      setAdjustmentType('INCREASE');
      setQuantity('');
      setReason('');
      setExpiryDate(toDateInputValue(product.expiryDate));
      setErrors({});
      setSubmitError(null);
    }
  }, [product, warehouses, defaultWarehouseId]);

  const currentWarehouseStock = useMemo(() => {
    if (!product?.inventoryBalances) return '0';
    const normalizedBatch = batchNumber.trim() || 'DEFAULT';
    const match = product.inventoryBalances.find(
      (b) =>
        (!warehouseId || b.warehouseId === warehouseId) &&
        b.batchNumber === normalizedBatch,
    );
    return match ? match.quantity : '0';
  }, [product, warehouseId, batchNumber]);

  if (!product) return null;

  const validate = (): boolean => {
    const nextErrors: Record<string, string> = {};
    if (!quantity.trim() || !QTY_REGEX.test(quantity.trim())) {
      nextErrors.quantity =
        'Quantity must be a valid non-negative number (up to 3 decimal places).';
    }
    if (reason.trim().length < 3) {
      nextErrors.reason = 'Reason must be at least 3 characters.';
    }
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    if (!validate()) return;

    setSubmitting(true);
    try {
      const updated = await adjustStock(product.id, {
        warehouseId: warehouseId.trim() || null,
        batchNumber: batchNumber.trim() || 'DEFAULT',
        adjustmentType,
        quantity: quantity.trim(),
        reason: reason.trim(),
        expiryDate: expiryDate.trim() ? `${expiryDate.trim()}T00:00:00.000Z` : undefined,
      });
      onSuccess(updated);
    } catch (err) {
      setSubmitError(
        err instanceof ApiClientError
          ? err.message
          : 'Failed to adjust stock. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
      onClick={() => !submitting && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Adjust Stock"
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#E5E7EB] bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#E5E7EB] px-6 py-4">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Adjust Stock</h2>
            <p className="text-[11px] text-slate-500">
              {product.name} ({product.sku})
            </p>
          </div>
          <button
            type="button"
            onClick={() => !submitting && onClose()}
            aria-label="Close stock adjustment modal"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 px-6 py-5" noValidate>
          {submitError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#DC2626]"
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{submitError}</span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-3 text-xs">
            <div>
              <span className="block text-[11px] text-slate-500">
                Current Warehouse / Batch Stock
              </span>
              <span className="mt-0.5 block text-base font-bold tabular-nums text-slate-900">
                {formatQuantityDisplay(currentWarehouseStock)} {product.unit}
              </span>
            </div>
            <div className="text-right">
              <span className="block text-[11px] text-slate-500">
                Total Product Stock
              </span>
              <span className="mt-0.5 block text-base font-bold tabular-nums text-slate-900">
                {formatQuantityDisplay(product.stockQty)} {product.unit}
              </span>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="adjust-warehouse"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Warehouse
              </label>
              <select
                id="adjust-warehouse"
                value={warehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
              >
                <option value="">Default Warehouse</option>
                {warehouses.map((wh) => (
                  <option key={wh.id} value={wh.id}>
                    {wh.name} ({wh.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="adjust-batch"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Batch Number
              </label>
              <input
                id="adjust-batch"
                type="text"
                value={batchNumber}
                onChange={(e) => setBatchNumber(e.target.value)}
                placeholder="DEFAULT"
                className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="adjust-type"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Adjustment Type *
              </label>
              <select
                id="adjust-type"
                value={adjustmentType}
                onChange={(e) =>
                  setAdjustmentType(e.target.value as StockAdjustmentType)
                }
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
              >
                <option value="INCREASE">INCREASE (+)</option>
                <option value="DECREASE">DECREASE (-)</option>
                <option value="SET">SET EXACT QTY (=)</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="adjust-qty"
                className="mb-1 block text-xs font-medium text-slate-700"
              >
                Quantity ({product.unit}) *
              </label>
              <input
                id="adjust-qty"
                type="text"
                inputMode="decimal"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                placeholder="10.000"
                className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm tabular-nums text-slate-900 focus:border-[#F97316] focus:outline-none"
              />
              {errors.quantity && (
                <p className="mt-1 text-[11px] text-[#DC2626]">{errors.quantity}</p>
              )}
            </div>
          </div>

          <div>
            <label
              htmlFor="adjust-reason"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Reason *
            </label>
            <input
              id="adjust-reason"
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Physical stock count reconciliation"
              className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
            />
            {errors.reason && (
              <p className="mt-1 text-[11px] text-[#DC2626]">{errors.reason}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="adjust-expiry"
              className="mb-1 block text-xs font-medium text-slate-700"
            >
              Expiry Date (Optional)
            </label>
            <input
              id="adjust-expiry"
              type="date"
              value={expiryDate}
              onChange={(e) => setExpiryDate(e.target.value)}
              className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-[#E5E7EB] pt-4">
            <Button
              type="button"
              variant="secondary"
              disabled={submitting}
              onClick={onClose}
              className="border-[#E5E7EB] bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={submitting}
              className="bg-[#F97316] px-4 py-2 text-xs font-semibold text-white hover:bg-[#EA580C]"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Updating Stock...</span>
                </>
              ) : (
                <span>Apply Adjustment</span>
              )}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

export interface DeleteProductModalProps {
  product: ProductRecord | null;
  onClose: () => void;
  onDeleted: (product: ProductRecord) => void;
}

export function DeleteProductModal({
  product,
  onClose,
  onDeleted,
}: DeleteProductModalProps) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
  }, [product]);

  if (!product) return null;

  const handleConfirm = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await deleteProduct(product.id);
      onDeleted(product);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Failed to delete product.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
      onClick={() => !submitting && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Delete Product"
        className="w-full max-w-md rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-base font-bold text-slate-900">Delete Product?</h2>
        <p className="mt-2 text-xs text-slate-600">
          Are you sure you want to delete{' '}
          <strong className="text-slate-900">{product.name}</strong> ({product.sku})?
          Products linked to existing sales invoices or purchase bills cannot be deleted.
        </p>

        {error && (
          <div
            role="alert"
            className="mt-3 flex items-center gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#DC2626]"
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="mt-5 flex items-center justify-end gap-2">
          <Button
            type="button"
            variant="secondary"
            disabled={submitting}
            onClick={onClose}
            className="border-[#E5E7EB] bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="danger"
            disabled={submitting}
            onClick={() => void handleConfirm()}
            className="bg-[#DC2626] px-4 py-2 text-xs font-semibold text-white hover:bg-red-700"
          >
            {submitting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Deleting...</span>
              </>
            ) : (
              <span>Confirm Delete</span>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}

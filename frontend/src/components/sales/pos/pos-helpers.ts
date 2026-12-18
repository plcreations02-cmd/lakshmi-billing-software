import type { GstType, PaymentMode } from '@/lib/api-client';
import type { DraftLineItem } from '../sales-helpers';

export interface PosShortcutItem {
  keys: string;
  description: string;
}

export const POS_SHORTCUTS: PosShortcutItem[] = [
  { keys: 'F2', description: 'Focus product / scanner search' },
  { keys: 'F4', description: 'Focus customer selector' },
  { keys: 'F6', description: 'Focus selected cart item quantity' },
  { keys: 'F8', description: 'Open / focus payment section' },
  { keys: 'F9', description: 'Complete payment & checkout (when valid)' },
  { keys: 'Delete', description: 'Remove selected cart item (when not typing in an input)' },
  { keys: 'Esc', description: 'Close open modal/dropdown or blur input' },
  { keys: 'Ctrl + Enter', description: 'Complete checkout (when valid)' },
];

export type PosPaymentSelection = PaymentMode | 'SPLIT';

export interface SplitPaymentRow {
  id: string;
  mode: Exclude<PaymentMode, 'CREDIT'>;
  amount: string;
  referenceNumber: string;
}

export interface PosHeldDraft {
  id: string;
  createdAt: string;
  label: string;
  customerId: string;
  customerName: string;
  gstType: GstType;
  items: DraftLineItem[];
  invoiceDiscount: string;
  selectedDiscountRuleId: string;
  loyaltyPointsToRedeem: string;
  paymentSelection: PosPaymentSelection;
  paidAmount: string;
  paidAmountTouched: boolean;
  splitPayments: SplitPaymentRow[];
  notes: string;
}

const ALLOWED_INPUT_SHORTCUT_KEYS = new Set([
  'F2',
  'F4',
  'F6',
  'F8',
  'F9',
  'Escape',
]);

/**
 * Extracts a clean SKU/barcode string from raw scanner input,
 * including JSON QR payloads ({"sku":"..."}, {"code":"..."}) and sku:/SKU: prefixes.
 */
export function extractScanCode(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        const candidate =
          parsed.sku ?? parsed.code ?? parsed.barcode ?? parsed.productCode;
        if (typeof candidate === 'string' && candidate.trim()) {
          return candidate.trim();
        }
      }
    } catch {
      // Fall through to prefix/raw handling
    }
  }

  const prefixMatch = /^(?:sku|barcode|code)\s*:\s*(.+)$/i.exec(trimmed);
  if (prefixMatch?.[1]) {
    return prefixMatch[1].trim();
  }

  return trimmed;
}

/**
 * Returns true when keyboard shortcuts should be blocked because the user is
 * editing text in an input, textarea, select, or contenteditable element,
 * unless the pressed shortcut is one of the allowed counter-speed keys
 * (F2, F4, F6, F8, F9, Escape, or Ctrl/Cmd+Enter).
 */
export function isShortcutBlockedTarget(
  target: EventTarget | null,
  event?: { key?: string; ctrlKey?: boolean; metaKey?: boolean },
): boolean {
  if (event) {
    const key = event.key ?? '';
    if (ALLOWED_INPUT_SHORTCUT_KEYS.has(key)) {
      return false;
    }
    if ((event.ctrlKey || event.metaKey) && key === 'Enter') {
      return false;
    }
  }

  if (!target || typeof (target as HTMLElement).tagName !== 'string') {
    return false;
  }

  const el = target as HTMLElement;
  const tag = el.tagName.toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  if (el.isContentEditable) {
    return true;
  }
  return false;
}

function getDraftsStorageKey(businessId: string | undefined): string {
  return `lakshmi_pos_drafts_${businessId?.trim() || 'default'}`;
}

export function loadPosDrafts(businessId: string | undefined): PosHeldDraft[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(getDraftsStorageKey(businessId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PosHeldDraft[]) : [];
  } catch {
    return [];
  }
}

export function savePosDrafts(
  businessId: string | undefined,
  drafts: PosHeldDraft[],
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      getDraftsStorageKey(businessId),
      JSON.stringify(drafts),
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function roundCurrency(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function sumSplitPayments(rows: SplitPaymentRow[]): number {
  const total = rows.reduce((acc, row) => {
    const parsed = Number.parseFloat(row.amount);
    if (!Number.isFinite(parsed) || parsed <= 0) return acc;
    return acc + roundCurrency(parsed);
  }, 0);
  return roundCurrency(total);
}

export function validateSplitPayments(
  rows: SplitPaymentRow[],
  grandTotal: number,
): { valid: boolean; totalAllocated: number; remaining: number; change: number; error: string | null } {
  if (rows.length === 0) {
    return {
      valid: false,
      totalAllocated: 0,
      remaining: roundCurrency(grandTotal),
      change: 0,
      error: 'Add at least one payment leg for split payment.',
    };
  }
  if (rows.length > 5) {
    return {
      valid: false,
      totalAllocated: 0,
      remaining: roundCurrency(grandTotal),
      change: 0,
      error: 'A maximum of 5 split payment legs is supported.',
    };
  }

  for (const row of rows) {
    const amt = Number.parseFloat(row.amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      return {
        valid: false,
        totalAllocated: sumSplitPayments(rows),
        remaining: roundCurrency(Math.max(0, grandTotal - sumSplitPayments(rows))),
        change: 0,
        error: `Enter a positive amount for ${row.mode} payment leg.`,
      };
    }
  }

  const totalAllocated = sumSplitPayments(rows);
  const remaining = roundCurrency(Math.max(0, grandTotal - totalAllocated));
  const change = roundCurrency(Math.max(0, totalAllocated - grandTotal));

  if (totalAllocated <= 0) {
    return {
      valid: false,
      totalAllocated,
      remaining,
      change,
      error: 'Split payment total must be greater than zero.',
    };
  }

  return {
    valid: true,
    totalAllocated,
    remaining,
    change,
    error: null,
  };
}

export function createSplitPaymentRow(
  mode: Exclude<PaymentMode, 'CREDIT'> = 'CASH',
  amount = '',
): SplitPaymentRow {
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `sp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return {
    id,
    mode,
    amount,
    referenceNumber: '',
  };
}

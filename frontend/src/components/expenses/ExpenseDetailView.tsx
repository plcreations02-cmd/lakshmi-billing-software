'use client';

import type { BranchSummary, DashboardSearchHit } from '@pl/shared';
import { Button, Card } from '@pl/ui';
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  Edit3,
  FileText,
  Loader2,
  LogIn,
  Paperclip,
  Printer,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { AuthModal } from '@/components/dashboard/AuthModal';
import { Sidebar } from '@/components/dashboard/Sidebar';
import { TopBar } from '@/components/dashboard/TopBar';
import {
  ApiClientError,
  cancelExpense,
  clearAccessToken,
  fetchDashboardOverview,
  fetchMyBusinesses,
  formatINRDisplay,
  getAccessToken,
  getExpense,
  getExpenseCategories,
  searchDashboard,
  updateExpense,
  type AuthSessionResponse,
  type BusinessMembership,
  type ExpenseDetailRecord,
  type ReceiptAttachment,
} from '@/lib/api-client';
import {
  buildStandaloneExpenseVoucherHtml,
  DEFAULT_EXPENSE_CATEGORIES,
  EXPENSE_STATUS_STYLES,
  formatExpenseDate,
  formatExpenseDateTime,
  formatFileSize,
  getExpensePaymentModeLabel,
  toDateInputValue,
} from './expenses-helpers';

const CUSTOM_CATEGORY_VALUE = '__CUSTOM__';
const MAX_RECEIPT_SIZE_BYTES = 10 * 1024 * 1024;

export interface ExpenseDetailViewProps {
  expenseId: string;
}

export function ExpenseDetailView({ expenseId }: ExpenseDetailViewProps) {
  const router = useRouter();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [desktopCollapsed, setDesktopCollapsed] = useState(false);

  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register'>('login');

  const [businesses, setBusinesses] = useState<BusinessMembership[]>([]);
  const [branches, setBranches] = useState<BranchSummary[]>([]);
  const [branchId, setBranchId] = useState<string | undefined>(undefined);
  const [alertCount, setAlertCount] = useState(0);

  const [topSearchQuery, setTopSearchQuery] = useState('');
  const [topSearchHits, setTopSearchHits] = useState<DashboardSearchHit[]>([]);
  const [topSearchLoading, setTopSearchLoading] = useState(false);

  const [expense, setExpense] = useState<ExpenseDetailRecord | null>(null);
  const [availableCategories, setAvailableCategories] = useState<string[]>([
    ...DEFAULT_EXPENSE_CATEGORIES,
  ]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Edit modal state
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editCategory, setEditCategory] = useState('');
  const [editCustomCategory, setEditCustomCategory] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editPayee, setEditPayee] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editReceipt, setEditReceipt] = useState<ReceiptAttachment | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [editSubmitting, setEditSubmitting] = useState(false);

  // Cancel modal state
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelSubmitting, setCancelSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    const token = getAccessToken();
    if (!token) {
      setIsAuthenticated(false);
      setExpense(null);
      setLoading(false);
      setError(null);
      return;
    }

    setIsAuthenticated(true);
    setLoading(true);
    setError(null);

    try {
      const [detail, myBusinesses, overview, catsRes] = await Promise.all([
        getExpense(expenseId),
        fetchMyBusinesses().catch(() => []),
        fetchDashboardOverview('7d').catch(() => null),
        getExpenseCategories().catch(() => null),
      ]);

      setExpense(detail);
      setBusinesses(myBusinesses);
      if (overview) {
        setBranches(overview.context.branches ?? []);
        setBranchId(overview.context.activeBranchId);
        setAlertCount(
          (overview.alerts.lowStock.length ?? 0) +
            (overview.alerts.expiringSoon.length ?? 0) +
            (overview.alerts.paymentReminders.length ?? 0),
        );
      }
      if (catsRes?.all && catsRes.all.length > 0) {
        setAvailableCategories(catsRes.all);
      }
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        clearAccessToken();
        setIsAuthenticated(false);
        setExpense(null);
        setError(null);
      } else {
        setError(
          err instanceof Error ? err.message : 'Failed to load expense detail.',
        );
      }
    } finally {
      setLoading(false);
    }
  }, [expenseId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const trimmed = topSearchQuery.trim();
    if (!trimmed || !isAuthenticated) {
      setTopSearchHits([]);
      setTopSearchLoading(false);
      return;
    }

    let cancelled = false;
    setTopSearchLoading(true);
    const timer = window.setTimeout(async () => {
      try {
        const result = await searchDashboard(trimmed, branchId);
        if (!cancelled) setTopSearchHits(result.hits);
      } catch {
        if (!cancelled) setTopSearchHits([]);
      } finally {
        if (!cancelled) setTopSearchLoading(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [topSearchQuery, branchId, isAuthenticated]);

  const handleToggleSidebar = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setMobileMenuOpen((prev) => !prev);
    } else {
      setDesktopCollapsed((prev) => !prev);
    }
  };

  const handleAuthSuccess = (session: AuthSessionResponse) => {
    setIsAuthenticated(true);
    setUserEmail(session.user?.email ?? null);
    void loadData();
  };

  const handleSignOut = () => {
    clearAccessToken();
    setIsAuthenticated(false);
    setUserEmail(null);
    setExpense(null);
  };

  const businessName = businesses[0]?.name || 'Lakshmi Traders';

  const handleDownloadVoucher = () => {
    if (!expense) return;
    const html = buildStandaloneExpenseVoucherHtml(expense, businessName);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${expense.referenceNumber || expense.id}-voucher.html`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  };

  const openEditModal = () => {
    if (!expense) return;
    const inList = availableCategories.some(
      (c) => c.toLowerCase() === expense.category.toLowerCase(),
    );
    if (inList) {
      const matched =
        availableCategories.find(
          (c) => c.toLowerCase() === expense.category.toLowerCase(),
        ) ?? expense.category;
      setEditCategory(matched);
      setEditCustomCategory('');
    } else {
      setEditCategory(CUSTOM_CATEGORY_VALUE);
      setEditCustomCategory(expense.category);
    }
    setEditTitle(expense.title);
    setEditPayee(expense.payeeName || '');
    setEditDate(toDateInputValue(expense.incurredAt));
    setEditNotes(expense.notes || '');
    setEditReceipt(expense.receiptAttachment);
    setEditError(null);
    setEditModalOpen(true);
  };

  const handleEditReceiptChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_RECEIPT_SIZE_BYTES) {
      setEditError('Receipt attachment must be 10 MB or smaller.');
      e.target.value = '';
      return;
    }
    setEditError(null);
    setEditReceipt({
      fileName: file.name,
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expense) return;
    setEditError(null);

    const resolvedCat =
      editCategory === CUSTOM_CATEGORY_VALUE
        ? editCustomCategory.trim()
        : editCategory.trim();

    if (resolvedCat.length < 2) {
      setEditError('Category must be at least 2 characters.');
      return;
    }
    if (editTitle.trim().length < 2) {
      setEditError('Title must be at least 2 characters.');
      return;
    }

    setEditSubmitting(true);
    try {
      const updated = await updateExpense(expense.id, {
        category: resolvedCat,
        title: editTitle.trim(),
        payeeName: editPayee.trim() || null,
        incurredAt: editDate
          ? new Date(`${editDate}T12:00:00.000Z`).toISOString()
          : undefined,
        notes: editNotes.trim() || null,
        receiptAttachment: editReceipt,
      });
      setExpense(updated);
      setEditModalOpen(false);
      setNotice('Expense details updated successfully.');
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : 'Failed to update expense.',
      );
    } finally {
      setEditSubmitting(false);
    }
  };

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expense) return;
    setCancelError(null);

    const trimmed = cancelReason.trim();
    if (trimmed.length < 3) {
      setCancelError('Please enter a cancellation reason (at least 3 characters).');
      return;
    }

    setCancelSubmitting(true);
    try {
      const cancelled = await cancelExpense(expense.id, trimmed);
      setExpense(cancelled);
      setCancelModalOpen(false);
      setCancelReason('');
      setNotice(
        'Expense cancelled and reversing payment transaction recorded.',
      );
    } catch (err) {
      setCancelError(
        err instanceof Error ? err.message : 'Failed to cancel expense.',
      );
    } finally {
      setCancelSubmitting(false);
    }
  };

  const statusStyle = expense ? EXPENSE_STATUS_STYLES[expense.status] : null;

  return (
    <div className="flex min-h-screen w-full overflow-x-hidden bg-[#F8FAFC]">
      <Sidebar
        activeNav="Expenses"
        onSelectNav={() => {}}
        businessName={businessName}
        branches={branches}
        activeBranchId={branchId}
        onBranchChange={(nextId) => setBranchId(nextId || undefined)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        desktopCollapsed={desktopCollapsed}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="no-print">
          <TopBar
            onToggleSidebar={handleToggleSidebar}
            searchQuery={topSearchQuery}
            onSearchChange={setTopSearchQuery}
            searchHits={topSearchHits}
            searchLoading={topSearchLoading}
            isAuthenticated={isAuthenticated}
            userEmail={userEmail}
            businessName={businessName}
            alertCount={alertCount}
            onNewBill={() => router.push('/sales/new')}
            onPrint={() => {
              if (typeof window !== 'undefined') window.print();
            }}
            onBellClick={() => {}}
            onHelpClick={() => {}}
            onOpenAuth={(mode) => {
              setAuthModalMode(mode);
              setAuthModalOpen(true);
            }}
            onSignOut={handleSignOut}
            onSelectSearchHit={(hit) => {
              if (hit.entityType === 'INVOICE') {
                router.push(`/sales/${hit.id}`);
              } else if (hit.entityType === 'PRODUCT') {
                router.push(`/inventory/${hit.id}`);
              }
            }}
          />
        </div>

        <main className="flex-1 space-y-5 p-4 sm:p-6">
          {/* Action Bar */}
          <div className="no-print flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Link
                href="/expenses"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                aria-label="Back to Expenses"
              >
                <ArrowLeft className="h-4 w-4" />
              </Link>
              <div>
                <h1 className="text-xl font-bold text-slate-900">
                  {expense?.referenceNumber || 'Expense Voucher'}
                </h1>
                <p className="text-xs text-slate-500">
                  {expense
                    ? `${expense.isPettyCash ? 'Petty Cash Voucher' : 'Expense Voucher'} · ${expense.category}`
                    : 'Voucher details, payment link, and audit trail'}
                </p>
              </div>
            </div>

            {expense && (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  onClick={() => {
                    if (typeof window !== 'undefined') window.print();
                  }}
                  className="border-[#E5E7EB] bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Print</span>
                </Button>
                <Button
                  variant="secondary"
                  onClick={handleDownloadVoucher}
                  className="border-[#E5E7EB] bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download Voucher</span>
                </Button>
                {expense.status === 'POSTED' && (
                  <>
                    <Button
                      variant="secondary"
                      onClick={openEditModal}
                      className="border-[#FED7AA] bg-[#FFF7ED] px-3 py-2 text-xs font-semibold text-[#C2410C] hover:bg-orange-100"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>Edit Expense</span>
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setCancelReason('');
                        setCancelError(null);
                        setCancelModalOpen(true);
                      }}
                      className="border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-semibold text-[#DC2626] hover:bg-red-100"
                    >
                      <Ban className="h-3.5 w-3.5" />
                      <span>Cancel Expense</span>
                    </Button>
                  </>
                )}
              </div>
            )}
          </div>

          {notice && (
            <div className="no-print flex items-center justify-between gap-3 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-2.5 text-xs text-[#15803D]">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{notice}</span>
              </div>
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label="Dismiss notice"
                className="rounded p-1 hover:bg-green-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {!isAuthenticated && !loading ? (
            <Card className="flex flex-col items-center justify-center rounded-xl border-[#E5E7EB] bg-white p-10 text-center">
              <LogIn className="h-8 w-8 text-[#F97316]" />
              <h2 className="mt-3 text-sm font-semibold text-slate-900">
                Sign in to view this expense voucher
              </h2>
              <Button
                variant="primary"
                onClick={() => {
                  setAuthModalMode('login');
                  setAuthModalOpen(true);
                }}
                className="mt-4 bg-[#F97316] px-4 py-2 text-xs font-semibold text-white hover:bg-[#EA580C]"
              >
                Sign In
              </Button>
            </Card>
          ) : loading ? (
            <Card className="flex items-center justify-center gap-2 rounded-xl border-[#E5E7EB] bg-white p-12 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-[#F97316]" />
              <span>Loading expense voucher...</span>
            </Card>
          ) : error || !expense ? (
            <Card className="flex flex-col items-center justify-center rounded-xl border-[#FECACA] bg-[#FEF2F2] p-8 text-center">
              <AlertCircle className="h-6 w-6 text-[#DC2626]" />
              <p className="mt-2 text-sm font-semibold text-[#DC2626]">
                {error || 'Expense voucher not found.'}
              </p>
              <Button
                variant="secondary"
                onClick={() => void loadData()}
                className="mt-4 border-[#FECACA] bg-white px-3 py-1.5 text-xs font-semibold text-[#DC2626]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retry</span>
              </Button>
            </Card>
          ) : (
            <div className="grid gap-5 lg:grid-cols-12">
              {/* Printable Voucher Sheet */}
              <Card
                data-testid="expense-voucher-sheet"
                className="rounded-xl border-[#E5E7EB] bg-white p-6 lg:col-span-8"
              >
                <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-[#F97316] pb-4">
                  <div>
                    <p className="text-xs font-bold tracking-wider text-[#F97316]">
                      LAKSHMI BILLING SUITE
                    </p>
                    <h2 className="mt-0.5 text-xl font-bold text-slate-900">
                      {businessName}
                    </h2>
                    <p className="text-xs text-slate-500">
                      Branch: {expense.branch.name} ({expense.branch.code})
                    </p>
                  </div>
                  <div className="text-left sm:text-right">
                    <p className="text-sm font-bold uppercase tracking-wide text-slate-900">
                      {expense.isPettyCash
                        ? 'Petty Cash Voucher'
                        : 'Expense Voucher'}
                    </p>
                    <p className="mt-0.5 text-xs font-semibold text-slate-800">
                      {expense.referenceNumber || expense.id}
                    </p>
                    <p className="text-xs text-slate-500">
                      Date: {formatExpenseDate(expense.incurredAt)}
                    </p>
                    {statusStyle && (
                      <span
                        data-testid="expense-status-badge"
                        className={`mt-1.5 inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusStyle.badgeClass}`}
                      >
                        {statusStyle.label}
                      </span>
                    )}
                  </div>
                </div>

                {expense.status === 'CANCELLED' && (
                  <div className="mt-4 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#B91C1C]">
                    <strong>Cancelled:</strong>{' '}
                    {expense.cancellationReason || 'Expense cancelled'}
                    {expense.cancelledAt && (
                      <span className="ml-1 text-[#DC2626]/80">
                        ({formatExpenseDateTime(expense.cancelledAt)})
                      </span>
                    )}
                  </div>
                )}

                <div className="mt-5 grid gap-4 sm:grid-cols-2">
                  <div className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Paid To / Vendor
                    </p>
                    <p className="mt-1 text-sm font-semibold text-slate-900">
                      {expense.payeeName || 'General Payee / Cash Counter'}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3.5">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Category &amp; Mode
                    </p>
                    <p className="mt-1 text-sm font-semibold text-slate-900">
                      {expense.category} ·{' '}
                      {getExpensePaymentModeLabel(expense.paymentMode)}
                    </p>
                  </div>
                </div>

                <div className="mt-5 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-y border-[#E5E7EB] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      <tr>
                        <th className="px-3 py-2.5">Description</th>
                        <th className="px-3 py-2.5">Category</th>
                        <th className="px-3 py-2.5">Type</th>
                        <th className="px-3 py-2.5 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E7EB]">
                      <tr>
                        <td className="px-3 py-3 font-semibold text-slate-900">
                          {expense.title}
                        </td>
                        <td className="px-3 py-3 text-slate-600">
                          {expense.category}
                        </td>
                        <td className="px-3 py-3 text-slate-600">
                          {expense.isPettyCash ? 'Petty Cash' : 'Regular'}
                        </td>
                        <td className="tabular-nums px-3 py-3 text-right text-sm font-bold text-[#F97316]">
                          {formatINRDisplay(expense.amount)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div className="mt-4 flex justify-end border-t border-[#E5E7EB] pt-4">
                  <div className="w-full max-w-xs space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">Payment Mode</span>
                      <span className="font-semibold text-slate-900">
                        {getExpensePaymentModeLabel(expense.paymentMode)}
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between border-t border-[#E5E7EB] pt-2">
                      <span className="text-sm font-bold text-slate-900">
                        Total Paid
                      </span>
                      <span className="tabular-nums text-lg font-bold text-[#F97316]">
                        {formatINRDisplay(expense.amount)}
                      </span>
                    </div>
                  </div>
                </div>

                {expense.receiptAttachment && (
                  <div className="mt-4 flex items-center gap-2.5 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-3.5 py-2.5 text-xs text-slate-700">
                    <Paperclip className="h-4 w-4 shrink-0 text-[#F97316]" />
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900">
                        {expense.receiptAttachment.fileName}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {expense.receiptAttachment.mimeType} ·{' '}
                        {formatFileSize(expense.receiptAttachment.sizeBytes)}
                      </p>
                    </div>
                  </div>
                )}

                {expense.notes && (
                  <div className="mt-4 border-t border-[#E5E7EB] pt-3 text-xs text-slate-600">
                    <strong className="text-slate-800">Notes:</strong>{' '}
                    {expense.notes}
                  </div>
                )}

                <div className="mt-8 flex flex-wrap justify-between gap-4 border-t border-dashed border-[#CBD5E1] pt-4 text-[11px] text-slate-500">
                  <span>Prepared By: Authorized Staff</span>
                  <span>Receiver Signature: ______________________</span>
                </div>
              </Card>

              {/* Right Column: Linked Payment + Audit Log */}
              <div className="no-print space-y-4 lg:col-span-4">
                {/* Linked Payment Transaction */}
                <Card className="rounded-xl border-[#E5E7EB] bg-white p-5">
                  <div className="mb-3 flex items-center gap-2">
                    <CreditCard className="h-4 w-4 text-[#F97316]" />
                    <h3 className="text-sm font-bold text-slate-900">
                      Linked Payment Transaction
                    </h3>
                  </div>

                  {expense.paymentTransaction ? (
                    <dl className="space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-slate-500">Reference #</dt>
                        <dd className="font-semibold text-slate-900">
                          {expense.paymentTransaction.referenceNumber}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-slate-500">Direction</dt>
                        <dd className="font-semibold text-[#C2410C]">
                          {expense.paymentTransaction.direction === 'OUT'
                            ? 'Cash / Bank Outflow'
                            : 'Inflow'}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-slate-500">Mode</dt>
                        <dd className="font-semibold text-slate-900">
                          {getExpensePaymentModeLabel(
                            expense.paymentTransaction.mode,
                          )}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-slate-500">Amount</dt>
                        <dd className="tabular-nums font-bold text-slate-900">
                          {formatINRDisplay(expense.paymentTransaction.amount)}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <dt className="text-slate-500">Posted At</dt>
                        <dd className="text-slate-700">
                          {formatExpenseDateTime(
                            expense.paymentTransaction.paidAt,
                          )}
                        </dd>
                      </div>
                    </dl>
                  ) : (
                    <p className="text-xs text-slate-500">
                      No linked payment transaction record.
                    </p>
                  )}
                </Card>

                {/* Audit Log Timeline */}
                <Card className="rounded-xl border-[#E5E7EB] bg-white p-5">
                  <div className="mb-3 flex items-center gap-2">
                    <Clock className="h-4 w-4 text-[#F97316]" />
                    <h3 className="text-sm font-bold text-slate-900">
                      Audit Log Timeline
                    </h3>
                  </div>

                  {expense.auditLogs.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No audit events recorded.
                    </p>
                  ) : (
                    <ol className="space-y-3 border-l-2 border-[#E5E7EB] pl-3.5">
                      {expense.auditLogs.map((log) => (
                        <li key={log.id} className="relative text-xs">
                          <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#F97316]" />
                          <p className="font-semibold text-slate-900">
                            {log.action.replace(/_/g, ' ')}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {formatExpenseDateTime(log.createdAt)}
                          </p>
                          {log.payload &&
                            typeof log.payload.reason === 'string' && (
                              <p className="mt-0.5 text-[11px] text-[#DC2626]">
                                Reason: {log.payload.reason}
                              </p>
                            )}
                          {log.payload &&
                            Array.isArray(log.payload.updatedFields) &&
                            log.payload.updatedFields.length > 0 && (
                              <p className="mt-0.5 text-[11px] text-slate-600">
                                Updated:{' '}
                                {(log.payload.updatedFields as string[]).join(
                                  ', ',
                                )}
                              </p>
                            )}
                        </li>
                      ))}
                    </ol>
                  )}
                </Card>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Edit Expense Modal */}
      {editModalOpen && expense && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Edit Expense"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between gap-2 border-b border-[#E5E7EB] pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Edit Expense
                </h2>
                <p className="text-xs text-slate-500">
                  Amount and payment mode are locked for accounting integrity.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditModalOpen(false)}
                aria-label="Close edit dialog"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="mt-4 space-y-4">
              {editError && (
                <div
                  role="alert"
                  className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#DC2626]"
                >
                  {editError}
                </div>
              )}

              <div>
                <label
                  htmlFor="edit-expense-category"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Category *
                </label>
                <select
                  id="edit-expense-category"
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
                >
                  {availableCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                  <option value={CUSTOM_CATEGORY_VALUE}>
                    + Custom Category...
                  </option>
                </select>
              </div>

              {editCategory === CUSTOM_CATEGORY_VALUE && (
                <div>
                  <label
                    htmlFor="edit-expense-custom-category"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Custom Category Name *
                  </label>
                  <input
                    id="edit-expense-custom-category"
                    type="text"
                    value={editCustomCategory}
                    onChange={(e) => setEditCustomCategory(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="edit-expense-title"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Title / Description *
                </label>
                <input
                  id="edit-expense-title"
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="edit-expense-payee"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Payee / Vendor
                  </label>
                  <input
                    id="edit-expense-payee"
                    type="text"
                    value={editPayee}
                    onChange={(e) => setEditPayee(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="edit-expense-date"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Date
                  </label>
                  <input
                    id="edit-expense-date"
                    type="date"
                    value={editDate}
                    onChange={(e) => setEditDate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="edit-expense-notes"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Notes
                </label>
                <textarea
                  id="edit-expense-notes"
                  rows={3}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
                />
              </div>

              <div>
                <span className="block text-xs font-semibold text-slate-700">
                  Receipt Attachment
                </span>
                <div className="mt-1 flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-2.5">
                  <label
                    htmlFor="edit-expense-receipt"
                    className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-[#F97316]"
                  >
                    <Paperclip className="h-3.5 w-3.5" />
                    <span>{editReceipt ? 'Replace' : 'Attach File'}</span>
                  </label>
                  <input
                    id="edit-expense-receipt"
                    type="file"
                    accept="image/*,.pdf"
                    onChange={handleEditReceiptChange}
                    className="sr-only"
                  />
                  {editReceipt ? (
                    <div className="flex flex-1 items-center justify-between gap-2 text-xs">
                      <span className="flex min-w-0 items-center gap-1.5 truncate text-slate-800">
                        <FileText className="h-3.5 w-3.5 shrink-0 text-[#F97316]" />
                        <span className="truncate">{editReceipt.fileName}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setEditReceipt(null)}
                        aria-label="Remove receipt"
                        className="rounded p-1 text-slate-400 hover:text-[#DC2626]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <span className="text-xs text-slate-500">
                      No receipt attached
                    </span>
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setEditModalOpen(false)}
                  className="border-[#E5E7EB] bg-white px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  disabled={editSubmitting}
                  className="bg-[#F97316] px-4 py-2 text-xs font-semibold text-white hover:bg-[#EA580C]"
                >
                  {editSubmitting ? 'Saving...' : 'Save Changes'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Cancel Expense Modal */}
      {cancelModalOpen && expense && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Cancel Expense"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between gap-2 border-b border-[#E5E7EB] pb-3">
              <h2 className="text-base font-bold text-slate-900">
                Cancel Expense
              </h2>
              <button
                type="button"
                onClick={() => setCancelModalOpen(false)}
                aria-label="Close cancel dialog"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmCancel} className="mt-4 space-y-4">
              <p className="text-xs text-slate-600">
                Cancelling{' '}
                <strong className="text-slate-900">
                  {expense.referenceNumber || expense.title}
                </strong>{' '}
                will create a reversing IN payment transaction of{' '}
                <strong className="tabular-nums text-slate-900">
                  {formatINRDisplay(expense.amount)}
                </strong>
                .
              </p>

              {cancelError && (
                <div
                  role="alert"
                  className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#DC2626]"
                >
                  {cancelError}
                </div>
              )}

              <div>
                <label
                  htmlFor="cancel-expense-reason"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Cancellation Reason *
                </label>
                <textarea
                  id="cancel-expense-reason"
                  rows={3}
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Enter reason (minimum 3 characters)..."
                  className="mt-1 w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm text-slate-900 focus:border-[#DC2626] focus:outline-none"
                />
              </div>

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setCancelModalOpen(false)}
                  className="border-[#E5E7EB] bg-white px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Keep Expense
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  disabled={cancelSubmitting}
                  className="bg-[#DC2626] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B91C1C]"
                >
                  {cancelSubmitting ? 'Cancelling...' : 'Confirm Cancellation'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      <AuthModal
        open={authModalOpen}
        initialMode={authModalMode}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={handleAuthSuccess}
      />
    </div>
  );
}

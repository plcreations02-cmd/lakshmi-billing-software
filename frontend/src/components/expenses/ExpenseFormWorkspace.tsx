'use client';

import type { BranchSummary, DashboardSearchHit } from '@pl/shared';
import { Button, Card } from '@pl/ui';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Coins,
  FileText,
  Loader2,
  LogIn,
  Paperclip,
  Plus,
  Printer,
  Trash2,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AuthModal } from '@/components/dashboard/AuthModal';
import { Sidebar } from '@/components/dashboard/Sidebar';
import { TopBar } from '@/components/dashboard/TopBar';
import {
  ApiClientError,
  clearAccessToken,
  createExpense,
  fetchDashboardOverview,
  fetchMyBusinesses,
  formatINRDisplay,
  getAccessToken,
  getExpenseCategories,
  searchDashboard,
  type AuthSessionResponse,
  type BusinessMembership,
  type ExpenseDetailRecord,
  type ExpensePaymentMode,
  type ReceiptAttachment,
} from '@/lib/api-client';
import {
  DEFAULT_EXPENSE_CATEGORIES,
  EXPENSE_PAYMENT_MODES,
  formatExpenseDate,
  formatFileSize,
  generateExpenseIdempotencyKey,
  getExpensePaymentModeLabel,
  getTodayDateInputValue,
} from './expenses-helpers';

const CUSTOM_CATEGORY_VALUE = '__CUSTOM__';
const MAX_RECEIPT_SIZE_BYTES = 10 * 1024 * 1024;

export function ExpenseFormWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialPettyCash = searchParams.get('pettyCash') === '1';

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

  const [availableCategories, setAvailableCategories] = useState<string[]>([
    ...DEFAULT_EXPENSE_CATEGORIES,
  ]);

  // Form state
  const [isPettyCash, setIsPettyCash] = useState<boolean>(initialPettyCash);
  const [selectedCategory, setSelectedCategory] = useState<string>(
    initialPettyCash ? 'Office Supplies' : 'Rent',
  );
  const [customCategory, setCustomCategory] = useState('');
  const [title, setTitle] = useState('');
  const [payeeName, setPayeeName] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [incurredDate, setIncurredDate] = useState<string>(() =>
    getTodayDateInputValue(),
  );
  const [paymentMode, setPaymentMode] = useState<ExpensePaymentMode>(
    initialPettyCash ? 'CASH' : 'UPI',
  );
  const [notes, setNotes] = useState('');
  const [receiptAttachment, setReceiptAttachment] =
    useState<ReceiptAttachment | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() =>
    generateExpenseIdempotencyKey(initialPettyCash),
  );

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [createdExpense, setCreatedExpense] =
    useState<ExpenseDetailRecord | null>(null);

  useEffect(() => {
    setIsPettyCash(initialPettyCash);
    setIdempotencyKey(generateExpenseIdempotencyKey(initialPettyCash));
    if (initialPettyCash) {
      setPaymentMode('CASH');
    }
  }, [initialPettyCash]);

  const loadWorkspaceContext = useCallback(async () => {
    const token = getAccessToken();
    if (!token) {
      setIsAuthenticated(false);
      setBusinesses([]);
      setBranches([]);
      setAlertCount(0);
      return;
    }

    setIsAuthenticated(true);
    try {
      const [myBusinesses, overview, catsRes] = await Promise.all([
        fetchMyBusinesses(),
        fetchDashboardOverview('7d').catch(() => null),
        getExpenseCategories().catch(() => null),
      ]);
      setBusinesses(myBusinesses);
      if (overview) {
        setBranches(overview.context.branches ?? []);
        setBranchId((prev) => prev ?? overview.context.activeBranchId);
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
        setBusinesses([]);
        setBranches([]);
      }
    }
  }, []);

  useEffect(() => {
    void loadWorkspaceContext();
  }, [loadWorkspaceContext]);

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
    setBranchId(undefined);
    void loadWorkspaceContext();
  };

  const handleSignOut = () => {
    clearAccessToken();
    setIsAuthenticated(false);
    setUserEmail(null);
    setBusinesses([]);
    setBranches([]);
    setBranchId(undefined);
  };

  const handleSwitchType = (nextPettyCash: boolean) => {
    setIsPettyCash(nextPettyCash);
    setIdempotencyKey(generateExpenseIdempotencyKey(nextPettyCash));
    if (nextPettyCash) {
      setPaymentMode('CASH');
    }
  };

  const handleReceiptChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) {
      setReceiptAttachment(null);
      return;
    }
    if (file.size > MAX_RECEIPT_SIZE_BYTES) {
      setFormError('Receipt attachment must be 10 MB or smaller.');
      e.target.value = '';
      return;
    }
    setFormError(null);
    setReceiptAttachment({
      fileName: file.name,
      mimeType: file.type || 'application/octet-stream',
      sizeBytes: file.size,
    });
  };

  const resolvedCategory = useMemo(() => {
    if (selectedCategory === CUSTOM_CATEGORY_VALUE) {
      return customCategory.trim();
    }
    return selectedCategory.trim();
  }, [selectedCategory, customCategory]);

  const parsedAmount = useMemo(() => {
    const n = Number.parseFloat(amountInput.trim());
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
  }, [amountInput]);

  const resetForm = (nextPettyCash: boolean) => {
    setCreatedExpense(null);
    setIsPettyCash(nextPettyCash);
    setSelectedCategory(nextPettyCash ? 'Office Supplies' : 'Rent');
    setCustomCategory('');
    setTitle('');
    setPayeeName('');
    setAmountInput('');
    setIncurredDate(getTodayDateInputValue());
    setPaymentMode(nextPettyCash ? 'CASH' : 'UPI');
    setNotes('');
    setReceiptAttachment(null);
    setFormError(null);
    setIdempotencyKey(generateExpenseIdempotencyKey(nextPettyCash));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!isAuthenticated) {
      setAuthModalMode('login');
      setAuthModalOpen(true);
      return;
    }

    if (resolvedCategory.length < 2) {
      setFormError('Please select or enter a valid category (at least 2 characters).');
      return;
    }

    if (title.trim().length < 2) {
      setFormError('Please enter an expense title/description (at least 2 characters).');
      return;
    }

    if (parsedAmount <= 0) {
      setFormError('Please enter a valid expense amount greater than ₹0.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await createExpense(
        {
          category: resolvedCategory,
          title: title.trim(),
          amount: parsedAmount.toFixed(2),
          paymentMode,
          branchId: branchId || null,
          payeeName: payeeName.trim() || null,
          isPettyCash,
          incurredAt: incurredDate
            ? new Date(`${incurredDate}T12:00:00.000Z`).toISOString()
            : null,
          notes: notes.trim() || null,
          receiptAttachment,
          idempotencyKey,
        },
        idempotencyKey,
      );
      setCreatedExpense(created);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Failed to record expense.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const businessName = businesses[0]?.name || 'Lakshmi Traders';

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

        <main className="flex-1 space-y-5 p-4 sm:p-6">
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-3">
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
                  {isPettyCash ? 'Record Petty Cash' : 'Add Business Expense'}
                </h1>
                <p className="text-xs text-slate-500">
                  Posts a linked cash/bank outflow transaction with optional
                  receipt metadata
                </p>
              </div>
            </div>
          </div>

          {/* Unauthenticated banner */}
          {!isAuthenticated && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FED7AA] bg-[#FFF7ED] px-4 py-3">
              <div className="flex items-center gap-2.5 text-xs text-slate-700">
                <LogIn className="h-4 w-4 shrink-0 text-[#F97316]" />
                <span>
                  Sign in or register a business account to save expenses and
                  petty cash vouchers.
                </span>
              </div>
              <Button
                variant="primary"
                onClick={() => {
                  setAuthModalMode('login');
                  setAuthModalOpen(true);
                }}
                className="bg-[#F97316] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#EA580C]"
              >
                Sign In
              </Button>
            </div>
          )}

          {/* Success Confirmation Screen */}
          {createdExpense ? (
            <Card className="mx-auto max-w-2xl rounded-xl border-[#BBF7D0] bg-white p-6">
              <div className="flex flex-col items-center text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#DCFCE7] text-[#16A34A]">
                  <CheckCircle2 className="h-6 w-6" />
                </div>
                <h2 className="mt-3 text-lg font-bold text-slate-900">
                  {createdExpense.isPettyCash
                    ? 'Petty Cash Recorded Successfully'
                    : 'Expense Recorded Successfully'}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  Voucher{' '}
                  <strong className="text-slate-900">
                    {createdExpense.referenceNumber || createdExpense.id}
                  </strong>{' '}
                  has been posted with a linked payment outflow.
                </p>

                <div className="mt-5 grid w-full gap-3 rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-4 text-left text-xs sm:grid-cols-2">
                  <div>
                    <p className="text-slate-500">Title</p>
                    <p className="mt-0.5 font-semibold text-slate-900">
                      {createdExpense.title}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Amount</p>
                    <p className="tabular-nums mt-0.5 text-base font-bold text-[#F97316]">
                      {formatINRDisplay(createdExpense.amount)}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Category &amp; Type</p>
                    <p className="mt-0.5 font-semibold text-slate-900">
                      {createdExpense.category} ·{' '}
                      {createdExpense.isPettyCash ? 'Petty Cash' : 'Regular'}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Payment Mode &amp; Date</p>
                    <p className="mt-0.5 font-semibold text-slate-900">
                      {getExpensePaymentModeLabel(createdExpense.paymentMode)} ·{' '}
                      {formatExpenseDate(createdExpense.incurredAt)}
                    </p>
                  </div>
                </div>

                <div className="mt-6 flex flex-wrap justify-center gap-2.5">
                  <Link
                    href={`/expenses/${createdExpense.id}`}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#F97316] px-4 py-2 text-xs font-semibold text-white hover:bg-[#EA580C]"
                  >
                    <Printer className="h-4 w-4" />
                    <span>View &amp; Print Voucher</span>
                  </Link>
                  <Button
                    variant="secondary"
                    onClick={() => resetForm(createdExpense.isPettyCash)}
                    className="border-[#E5E7EB] bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                  >
                    <Plus className="h-4 w-4" />
                    <span>Add Another</span>
                  </Button>
                  <Link
                    href="/expenses"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <span>All Expenses</span>
                  </Link>
                </div>
              </div>
            </Card>
          ) : (
            <form
              onSubmit={handleSubmit}
              className="grid gap-5 lg:grid-cols-12"
            >
              {/* Left Form Card */}
              <Card className="space-y-5 rounded-xl border-[#E5E7EB] bg-white p-5 lg:col-span-8">
                {/* Expense Type Toggle */}
                <div>
                  <span className="block text-xs font-semibold text-slate-700">
                    Entry Type
                  </span>
                  <div
                    role="group"
                    aria-label="Expense Entry Type"
                    className="mt-2 grid grid-cols-2 gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => handleSwitchType(false)}
                      aria-pressed={!isPettyCash}
                      className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-xs font-semibold transition-colors ${
                        !isPettyCash
                          ? 'border-[#F97316] bg-[#FFF7ED] text-[#C2410C]'
                          : 'border-[#E5E7EB] bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Wallet className="h-4 w-4" />
                      <span>Regular Expense</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSwitchType(true)}
                      aria-pressed={isPettyCash}
                      className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-xs font-semibold transition-colors ${
                        isPettyCash
                          ? 'border-[#7C3AED] bg-[#F5F3FF] text-[#6D28D9]'
                          : 'border-[#E5E7EB] bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Coins className="h-4 w-4" />
                      <span>Petty Cash</span>
                    </button>
                  </div>
                </div>

                {formError && (
                  <div
                    role="alert"
                    className="flex items-center gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2.5 text-xs font-medium text-[#DC2626]"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}

                {/* Category + Custom Category */}
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="expense-category"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Category *
                    </label>
                    <select
                      id="expense-category"
                      value={selectedCategory}
                      onChange={(e) => setSelectedCategory(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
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

                  {selectedCategory === CUSTOM_CATEGORY_VALUE ? (
                    <div>
                      <label
                        htmlFor="expense-custom-category"
                        className="block text-xs font-semibold text-slate-700"
                      >
                        Custom Category Name *
                      </label>
                      <input
                        id="expense-custom-category"
                        type="text"
                        value={customCategory}
                        onChange={(e) => setCustomCategory(e.target.value)}
                        placeholder="e.g. Packaging Tape, Tea & Snacks"
                        className="mt-1.5 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#F97316] focus:outline-none"
                      />
                    </div>
                  ) : (
                    <div>
                      <label
                        htmlFor="expense-date"
                        className="block text-xs font-semibold text-slate-700"
                      >
                        Expense Date *
                      </label>
                      <input
                        id="expense-date"
                        type="date"
                        value={incurredDate}
                        onChange={(e) => setIncurredDate(e.target.value)}
                        className="mt-1.5 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
                      />
                    </div>
                  )}
                </div>

                {selectedCategory === CUSTOM_CATEGORY_VALUE && (
                  <div>
                    <label
                      htmlFor="expense-date"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Expense Date *
                    </label>
                    <input
                      id="expense-date"
                      type="date"
                      value={incurredDate}
                      onChange={(e) => setIncurredDate(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none sm:max-w-xs"
                    />
                  </div>
                )}

                {/* Title & Payee */}
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="expense-title"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Title / Description *
                    </label>
                    <input
                      id="expense-title"
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder={
                        isPettyCash
                          ? 'e.g. Courier & stationery cash'
                          : 'e.g. Monthly shop rent'
                      }
                      className="mt-1.5 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#F97316] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="expense-payee"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Payee / Vendor
                    </label>
                    <input
                      id="expense-payee"
                      type="text"
                      value={payeeName}
                      onChange={(e) => setPayeeName(e.target.value)}
                      placeholder="e.g. Sri Venkateswara Properties"
                      className="mt-1.5 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#F97316] focus:outline-none"
                    />
                  </div>
                </div>

                {/* Amount */}
                <div>
                  <label
                    htmlFor="expense-amount"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Amount (INR) *
                  </label>
                  <div className="relative mt-1.5 sm:max-w-xs">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-slate-400">
                      ₹
                    </span>
                    <input
                      id="expense-amount"
                      type="text"
                      inputMode="decimal"
                      value={amountInput}
                      onChange={(e) => setAmountInput(e.target.value)}
                      placeholder="0.00"
                      className="tabular-nums w-full rounded-lg border border-[#E5E7EB] bg-white py-2 pl-7 pr-3 text-base font-semibold text-slate-900 placeholder:text-slate-400 focus:border-[#F97316] focus:outline-none"
                    />
                  </div>
                </div>

                {/* 4-button single-row Payment Mode grid */}
                <div>
                  <span className="block text-xs font-semibold text-slate-700">
                    Payment Mode *
                  </span>
                  <div
                    role="group"
                    aria-label="Payment Mode"
                    className="mt-2 grid grid-cols-4 gap-2"
                  >
                    {EXPENSE_PAYMENT_MODES.map((m) => {
                      const active = paymentMode === m.value;
                      return (
                        <button
                          key={m.value}
                          type="button"
                          onClick={() => setPaymentMode(m.value)}
                          aria-pressed={active}
                          className={`rounded-lg border px-2 py-2.5 text-center text-xs font-semibold transition-colors ${
                            active
                              ? 'border-[#F97316] bg-[#FFF7ED] text-[#C2410C]'
                              : 'border-[#E5E7EB] bg-white text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {m.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Notes */}
                <div>
                  <label
                    htmlFor="expense-notes"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Notes / Reference
                  </label>
                  <textarea
                    id="expense-notes"
                    rows={3}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Bill number, UTR reference, or remarks..."
                    className="mt-1.5 w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#F97316] focus:outline-none"
                  />
                </div>

                {/* Optional Receipt Attachment */}
                <div>
                  <label
                    htmlFor="expense-receipt"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Receipt Attachment (Optional)
                  </label>
                  <div className="mt-1.5 flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-3">
                    <label
                      htmlFor="expense-receipt"
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-[#F97316] hover:text-[#F97316]"
                    >
                      <Paperclip className="h-3.5 w-3.5" />
                      <span>
                        {receiptAttachment ? 'Change File' : 'Attach Receipt'}
                      </span>
                    </label>
                    <input
                      id="expense-receipt"
                      type="file"
                      accept="image/*,.pdf"
                      onChange={handleReceiptChange}
                      className="sr-only"
                    />
                    {receiptAttachment ? (
                      <div className="flex flex-1 items-center justify-between gap-2 text-xs">
                        <div className="flex min-w-0 items-center gap-2">
                          <FileText className="h-4 w-4 shrink-0 text-[#F97316]" />
                          <span className="truncate font-medium text-slate-900">
                            {receiptAttachment.fileName}
                          </span>
                          <span className="shrink-0 text-[11px] text-slate-500">
                            ({formatFileSize(receiptAttachment.sizeBytes)})
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setReceiptAttachment(null)}
                          aria-label="Remove receipt attachment"
                          className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-[#DC2626]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs text-slate-500">
                        PDF or image up to 10 MB (metadata stored with voucher)
                      </span>
                    )}
                  </div>
                </div>
              </Card>

              {/* Right Summary Card */}
              <div className="space-y-4 lg:col-span-4">
                <Card className="sticky top-6 space-y-4 rounded-xl border-[#E5E7EB] bg-white p-5">
                  <h2 className="text-sm font-bold text-slate-900">
                    Voucher Summary
                  </h2>

                  <dl className="space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-slate-500">Type</dt>
                      <dd className="font-semibold text-slate-900">
                        {isPettyCash ? 'Petty Cash' : 'Regular Expense'}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-slate-500">Category</dt>
                      <dd className="font-semibold text-slate-900">
                        {resolvedCategory || '—'}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-slate-500">Payee</dt>
                      <dd className="truncate font-semibold text-slate-900">
                        {payeeName.trim() || 'General Payee'}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-slate-500">Payment Mode</dt>
                      <dd className="font-semibold text-slate-900">
                        {getExpensePaymentModeLabel(paymentMode)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-slate-500">Date</dt>
                      <dd className="font-semibold text-slate-900">
                        {formatExpenseDate(incurredDate)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-slate-500">Receipt</dt>
                      <dd className="truncate font-semibold text-slate-900">
                        {receiptAttachment
                          ? receiptAttachment.fileName
                          : 'None'}
                      </dd>
                    </div>
                  </dl>

                  <div className="border-t border-[#E5E7EB] pt-3">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-600">
                        Total Outflow
                      </span>
                      <span
                        data-testid="summary-expense-amount"
                        className="tabular-nums text-xl font-bold text-[#F97316]"
                      >
                        {formatINRDisplay(parsedAmount)}
                      </span>
                    </div>
                  </div>

                  <Button
                    type="submit"
                    variant="primary"
                    disabled={submitting}
                    className="w-full justify-center bg-[#F97316] py-2.5 text-xs font-semibold text-white hover:bg-[#EA580C]"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Recording...</span>
                      </>
                    ) : (
                      <span>
                        {isPettyCash
                          ? 'Record Petty Cash'
                          : 'Record Expense'}
                      </span>
                    )}
                  </Button>

                  <Link
                    href="/expenses"
                    className="block w-full rounded-lg border border-[#E5E7EB] bg-white py-2 text-center text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </Link>
                </Card>
              </div>
            </form>
          )}
        </main>
      </div>

      <AuthModal
        open={authModalOpen}
        initialMode={authModalMode}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={handleAuthSuccess}
      />
    </div>
  );
}

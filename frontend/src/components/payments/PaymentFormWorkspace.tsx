'use client';

import type { BranchSummary, DashboardSearchHit } from '@pl/shared';
import { Button, Card } from '@pl/ui';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  Eraser,
  FileText,
  Loader2,
  LogIn,
  Sparkles,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { AuthModal } from '@/components/dashboard/AuthModal';
import { Sidebar } from '@/components/dashboard/Sidebar';
import { TopBar } from '@/components/dashboard/TopBar';
import {
  ApiClientError,
  clearAccessToken,
  createPayout,
  createReceipt,
  fetchDashboardOverview,
  fetchMyBusinesses,
  formatINRDisplay,
  getAccessToken,
  listParties,
  listPurchaseBills,
  listSalesInvoices,
  searchDashboard,
  type AuthSessionResponse,
  type BusinessMembership,
  type PartyRecord,
  type PaymentDetailRecord,
  type SettlementPaymentMode,
} from '@/lib/api-client';
import {
  computeFifoAllocations,
  DOCUMENT_STATUS_STYLES,
  formatPaymentDate,
  generatePaymentIdempotencyKey,
  getPaymentModeLabel,
  getTodayDateInputValue,
  parseMoneyInput,
  roundMoney,
  SETTLEMENT_PAYMENT_MODES,
  type AllocatableDocument,
} from './payments-helpers';

export interface PaymentFormWorkspaceProps {
  mode: 'RECEIPT' | 'PAYOUT';
}

export function PaymentFormWorkspace({ mode }: PaymentFormWorkspaceProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialPartyId = searchParams.get('partyId')?.trim() || '';

  const isReceipt = mode === 'RECEIPT';
  const pageTitle = isReceipt ? 'Receive Customer Payment' : 'Pay Supplier';
  const partyLabel = isReceipt ? 'Customer' : 'Supplier';
  const docPlural = isReceipt ? 'Sales Invoices' : 'Purchase Bills';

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

  // Parties & Open Documents
  const [parties, setParties] = useState<PartyRecord[]>([]);
  const [partiesLoading, setPartiesLoading] = useState(false);
  const [selectedPartyId, setSelectedPartyId] = useState(initialPartyId);
  const [openDocs, setOpenDocs] = useState<AllocatableDocument[]>([]);
  const [docsLoading, setDocsLoading] = useState(false);

  // Payment Form State
  const [paymentAmountStr, setPaymentAmountStr] = useState('');
  const [paymentMode, setPaymentMode] = useState<SettlementPaymentMode>('CASH');
  const [paidDate, setPaidDate] = useState<string>(() => getTodayDateInputValue());
  const [notes, setNotes] = useState('');
  const [allocations, setAllocations] = useState<Record<string, string>>({});
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() =>
    generatePaymentIdempotencyKey(mode),
  );

  // Submission & Confirmation State
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [createdPayment, setCreatedPayment] = useState<PaymentDetailRecord | null>(
    null,
  );

  const loadContextAndParties = useCallback(async () => {
    const token = getAccessToken();
    if (!token) {
      setIsAuthenticated(false);
      setParties([]);
      setOpenDocs([]);
      return;
    }

    setIsAuthenticated(true);
    setPartiesLoading(true);
    try {
      const [myBusinesses, overview, partiesRes] = await Promise.all([
        fetchMyBusinesses(),
        fetchDashboardOverview('7d').catch(() => null),
        listParties({ isActive: true, limit: 100 }),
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

      const eligible = partiesRes.items.filter((p) =>
        isReceipt
          ? p.type === 'CUSTOMER' || p.type === 'BOTH'
          : p.type === 'SUPPLIER' || p.type === 'BOTH',
      );
      setParties(eligible);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        clearAccessToken();
        setIsAuthenticated(false);
        setParties([]);
      } else {
        setFormError(
          err instanceof Error ? err.message : `Failed to load ${partyLabel.toLowerCase()}s.`,
        );
      }
    } finally {
      setPartiesLoading(false);
    }
  }, [isReceipt, partyLabel]);

  useEffect(() => {
    void loadContextAndParties();
  }, [loadContextAndParties]);

  // Load unpaid/partial documents whenever selectedPartyId changes
  useEffect(() => {
    if (!isAuthenticated || !selectedPartyId) {
      setOpenDocs([]);
      setAllocations({});
      return;
    }

    let cancelled = false;
    setDocsLoading(true);
    setAllocations({});
    setFormError(null);

    const loadDocs = async () => {
      try {
        if (isReceipt) {
          const res = await listSalesInvoices({
            customerId: selectedPartyId,
            limit: 100,
          });
          if (cancelled) return;
          const unpaid: AllocatableDocument[] = res.items
            .filter(
              (inv) =>
                inv.status !== 'CANCELLED' &&
                Number.parseFloat(inv.balanceDue) > 0,
            )
            .sort(
              (a, b) =>
                new Date(a.issuedAt).getTime() - new Date(b.issuedAt).getTime(),
            )
            .map((inv) => ({
              id: inv.id,
              documentNumber: inv.invoiceNumber,
              date: inv.issuedAt,
              dueDate: inv.dueDate,
              totalAmount: Number.parseFloat(inv.totalAmount) || 0,
              paidAmount: Number.parseFloat(inv.paidAmount) || 0,
              balanceDue: Number.parseFloat(inv.balanceDue) || 0,
              status: inv.status,
            }));
          setOpenDocs(unpaid);
        } else {
          const res = await listPurchaseBills({
            supplierId: selectedPartyId,
            limit: 100,
          });
          if (cancelled) return;
          const unpaid: AllocatableDocument[] = res.items
            .filter(
              (bill) =>
                bill.status !== 'CANCELLED' &&
                Number.parseFloat(bill.balanceDue) > 0,
            )
            .sort(
              (a, b) =>
                new Date(a.billedAt).getTime() - new Date(b.billedAt).getTime(),
            )
            .map((bill) => ({
              id: bill.id,
              documentNumber: bill.billNumber,
              date: bill.billedAt,
              dueDate: bill.dueDate,
              totalAmount: Number.parseFloat(bill.totalAmount) || 0,
              paidAmount: Number.parseFloat(bill.paidAmount) || 0,
              balanceDue: Number.parseFloat(bill.balanceDue) || 0,
              status: bill.status,
            }));
          setOpenDocs(unpaid);
        }
      } catch (err) {
        if (!cancelled) {
          setOpenDocs([]);
          setFormError(
            err instanceof Error
              ? err.message
              : `Failed to load unpaid ${docPlural.toLowerCase()}.`,
          );
        }
      } finally {
        if (!cancelled) setDocsLoading(false);
      }
    };

    void loadDocs();
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, selectedPartyId, isReceipt, docPlural]);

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

  const selectedParty = useMemo(
    () => parties.find((p) => p.id === selectedPartyId) ?? null,
    [parties, selectedPartyId],
  );

  const paymentAmount = useMemo(
    () => parseMoneyInput(paymentAmountStr),
    [paymentAmountStr],
  );

  const allocationMetrics = useMemo(() => {
    let totalAllocated = 0;
    const rowErrors: Record<string, string> = {};

    for (const doc of openDocs) {
      const raw = allocations[doc.id];
      if (!raw || raw.trim() === '') continue;
      const val = Number.parseFloat(raw);
      if (!Number.isFinite(val) || val < 0) {
        rowErrors[doc.id] = 'Enter a valid amount';
        continue;
      }
      const rounded = roundMoney(val);
      if (rounded > roundMoney(doc.balanceDue) + 0.001) {
        rowErrors[doc.id] = `Max ${formatINRDisplay(doc.balanceDue)}`;
      }
      totalAllocated = roundMoney(totalAllocated + rounded);
    }

    const exceedsPayment =
      paymentAmount > 0 && totalAllocated > roundMoney(paymentAmount) + 0.001;
    const advanceRemainder = roundMoney(Math.max(0, paymentAmount - totalAllocated));

    return {
      totalAllocated,
      advanceRemainder,
      rowErrors,
      exceedsPayment,
      hasRowErrors: Object.keys(rowErrors).length > 0,
    };
  }, [openDocs, allocations, paymentAmount]);

  const totalOpenOutstanding = useMemo(
    () => roundMoney(openDocs.reduce((sum, d) => sum + d.balanceDue, 0)),
    [openDocs],
  );

  const handleToggleDocCheckbox = (doc: AllocatableDocument, checked: boolean) => {
    setFormError(null);
    if (!checked) {
      setAllocations((prev) => {
        const next = { ...prev };
        delete next[doc.id];
        return next;
      });
      return;
    }

    const currentAllocated = allocationMetrics.totalAllocated;
    if (paymentAmount > 0) {
      const remaining = roundMoney(Math.max(0, paymentAmount - currentAllocated));
      const toAllocate = roundMoney(
        Math.min(doc.balanceDue, remaining > 0 ? remaining : doc.balanceDue),
      );
      setAllocations((prev) => ({
        ...prev,
        [doc.id]: toAllocate.toFixed(2),
      }));
    } else {
      setAllocations((prev) => {
        const next = { ...prev, [doc.id]: doc.balanceDue.toFixed(2) };
        const sum = roundMoney(
          Object.values(next).reduce((acc, v) => acc + parseMoneyInput(v), 0),
        );
        setPaymentAmountStr(sum.toFixed(2));
        return next;
      });
    }
  };

  const handleRowAllocationChange = (docId: string, value: string) => {
    setFormError(null);
    setAllocations((prev) => {
      if (value.trim() === '') {
        const next = { ...prev };
        delete next[docId];
        return next;
      }
      return { ...prev, [docId]: value };
    });
  };

  const handleAutoAllocateFifo = () => {
    setFormError(null);
    if (openDocs.length === 0) return;

    let targetAmount = paymentAmount;
    if (targetAmount <= 0) {
      targetAmount = totalOpenOutstanding;
      setPaymentAmountStr(targetAmount.toFixed(2));
    }
    const next = computeFifoAllocations(targetAmount, openDocs);
    setAllocations(next);
  };

  const handleClearAllocations = () => {
    setFormError(null);
    setAllocations({});
  };

  const handleRecordAnother = () => {
    setCreatedPayment(null);
    setPaymentAmountStr('');
    setPaymentMode('CASH');
    setPaidDate(getTodayDateInputValue());
    setNotes('');
    setAllocations({});
    setFormError(null);
    setIdempotencyKey(generatePaymentIdempotencyKey(mode));
    void loadContextAndParties();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!isAuthenticated) {
      setAuthModalMode('login');
      setAuthModalOpen(true);
      return;
    }

    if (!selectedPartyId) {
      setFormError(`Please select a ${partyLabel.toLowerCase()}.`);
      return;
    }

    if (paymentAmount <= 0) {
      setFormError('Payment amount must be greater than zero.');
      return;
    }

    if (allocationMetrics.hasRowErrors) {
      setFormError('Please fix allocation amounts that exceed document balance.');
      return;
    }

    if (allocationMetrics.exceedsPayment) {
      setFormError(
        `Total allocated (${formatINRDisplay(allocationMetrics.totalAllocated)}) cannot exceed payment amount (${formatINRDisplay(paymentAmount)}).`,
      );
      return;
    }

    const paidAtIso = paidDate
      ? new Date(`${paidDate}T${new Date().toISOString().slice(11)}`).toISOString()
      : undefined;

    setSubmitting(true);
    try {
      if (isReceipt) {
        const receiptAllocations = openDocs
          .map((doc) => ({
            salesInvoiceId: doc.id,
            amount: parseMoneyInput(allocations[doc.id] ?? ''),
          }))
          .filter((item) => item.amount > 0)
          .map((item) => ({
            salesInvoiceId: item.salesInvoiceId,
            amount: item.amount.toFixed(2),
          }));

        const created = await createReceipt(
          {
            partyId: selectedPartyId,
            branchId: branchId ?? null,
            mode: paymentMode,
            amount: paymentAmount.toFixed(2),
            paidAt: paidAtIso ?? null,
            notes: notes.trim() || null,
            allocations: receiptAllocations,
            idempotencyKey,
          },
          idempotencyKey,
        );
        setCreatedPayment(created);
      } else {
        const payoutAllocations = openDocs
          .map((doc) => ({
            purchaseBillId: doc.id,
            amount: parseMoneyInput(allocations[doc.id] ?? ''),
          }))
          .filter((item) => item.amount > 0)
          .map((item) => ({
            purchaseBillId: item.purchaseBillId,
            amount: item.amount.toFixed(2),
          }));

        const created = await createPayout(
          {
            partyId: selectedPartyId,
            branchId: branchId ?? null,
            mode: paymentMode,
            amount: paymentAmount.toFixed(2),
            paidAt: paidAtIso ?? null,
            notes: notes.trim() || null,
            allocations: payoutAllocations,
            idempotencyKey,
          },
          idempotencyKey,
        );
        setCreatedPayment(created);
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        setFormError(err.message);
      } else {
        setFormError(
          err instanceof Error ? err.message : 'Failed to record payment.',
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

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
    void loadContextAndParties();
  };

  const handleSignOut = () => {
    clearAccessToken();
    setIsAuthenticated(false);
    setUserEmail(null);
    setParties([]);
    setOpenDocs([]);
    setNotice('Signed out of Lakshmi Billing Suite.');
  };

  const businessName = businesses[0]?.name || 'Lakshmi Traders';

  return (
    <div className="flex min-h-screen w-full overflow-x-hidden bg-[#F8FAFC]">
      <Sidebar
        activeNav="Payments"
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
          onBellClick={() =>
            setNotice(
              alertCount > 0
                ? `${alertCount} active alert${alertCount === 1 ? '' : 's'} require attention.`
                : 'No pending alerts.',
            )
          }
          onHelpClick={() =>
            setNotice(
              'Select a party, enter payment amount, and use Auto-Allocate (FIFO) or allocate manually.',
            )
          }
          onOpenAuth={(authMode) => {
            setAuthModalMode(authMode);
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
            <div>
              <Link
                href="/payments"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-[#F97316]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back to Payments &amp; Settlements</span>
              </Link>
              <h1 className="mt-1 text-xl font-bold text-slate-900">
                {pageTitle}
              </h1>
            </div>

            <div className="flex items-center gap-2">
              {isReceipt ? (
                <Link
                  href="/payments/pay"
                  className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Switch to Pay Supplier
                </Link>
              ) : (
                <Link
                  href="/payments/receive"
                  className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Switch to Receive Payment
                </Link>
              )}
            </div>
          </div>

          {/* Unauthenticated banner */}
          {!isAuthenticated && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FED7AA] bg-[#FFF7ED] px-4 py-3">
              <div className="flex items-center gap-2.5 text-xs text-slate-700">
                <LogIn className="h-4 w-4 shrink-0 text-[#F97316]" />
                <span>
                  Sign in or register a business account to record{' '}
                  {isReceipt ? 'customer receipts' : 'supplier payouts'}.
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

          {notice && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-[#E5E7EB] bg-white px-4 py-2.5 text-xs text-slate-700 shadow-xs">
              <span>{notice}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                aria-label="Dismiss notice"
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Success Confirmation Screen */}
          {createdPayment ? (
            <Card className="mx-auto max-w-2xl rounded-2xl border-[#BBF7D0] bg-white p-6 shadow-xs sm:p-8">
              <div className="flex flex-col items-center text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#ECFDF5] text-[#16A34A]">
                  <CheckCircle2 className="h-6 w-6" />
                </div>
                <h2 className="mt-3 text-lg font-bold text-slate-900">
                  {isReceipt
                    ? 'Customer Receipt Recorded Successfully'
                    : 'Supplier Payout Recorded Successfully'}
                </h2>
                <p className="mt-1 text-sm font-semibold text-[#F97316]">
                  {createdPayment.referenceNumber}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  Posted · {getPaymentModeLabel(createdPayment.mode)} ·{' '}
                  {createdPayment.party?.name || partyLabel}
                </p>
              </div>

              <div className="mt-6 grid gap-3 rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-4 sm:grid-cols-3">
                <div>
                  <span className="block text-[11px] text-slate-500">
                    Payment Amount
                  </span>
                  <span className="mt-0.5 block text-base font-bold tabular-nums text-slate-900">
                    {formatINRDisplay(createdPayment.amount)}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-500">
                    Total Allocated
                  </span>
                  <span className="mt-0.5 block text-base font-bold tabular-nums text-[#15803D]">
                    {formatINRDisplay(createdPayment.allocatedAmount)}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-slate-500">
                    Advance / Unallocated
                  </span>
                  <span className="mt-0.5 block text-base font-bold tabular-nums text-[#B45309]">
                    {formatINRDisplay(createdPayment.unallocatedAmount)}
                  </span>
                </div>
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                <Link
                  href={`/payments/${createdPayment.id}?format=a4`}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#F97316] px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#EA580C]"
                >
                  <FileText className="h-4 w-4" />
                  <span>View &amp; Print Receipt</span>
                </Link>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={handleRecordAnother}
                  className="border-[#E5E7EB] bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Record Another
                </Button>
                <Link
                  href="/payments"
                  className="inline-flex items-center rounded-lg border border-[#E5E7EB] bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Payment History
                </Link>
              </div>
            </Card>
          ) : (
            <form onSubmit={handleSubmit} className="grid gap-5 lg:grid-cols-12">
              {/* Left 8 Cols: Party, Payment Details & Allocations */}
              <div className="space-y-5 lg:col-span-8">
                {formError && (
                  <div
                    role="alert"
                    className="flex items-center gap-2.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs font-medium text-[#DC2626]"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}

                {/* Party & Payment Info Card */}
                <Card className="rounded-xl border-[#E5E7EB] bg-white p-5">
                  <h2 className="text-sm font-bold text-slate-900">
                    1. {partyLabel} &amp; Payment Details
                  </h2>

                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <label
                        htmlFor="payment-party"
                        className="mb-1 block text-xs font-semibold text-slate-700"
                      >
                        Select {partyLabel} <span className="text-[#DC2626]">*</span>
                      </label>
                      <select
                        id="payment-party"
                        value={selectedPartyId}
                        onChange={(e) => {
                          setSelectedPartyId(e.target.value);
                          setFormError(null);
                        }}
                        disabled={!isAuthenticated || partiesLoading}
                        className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none disabled:bg-slate-50"
                      >
                        <option value="">
                          {partiesLoading
                            ? `Loading ${partyLabel.toLowerCase()}s...`
                            : `Choose a ${partyLabel.toLowerCase()}...`}
                        </option>
                        {parties.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                            {p.phone ? ` (${p.phone})` : ''} — Bal:{' '}
                            {formatINRDisplay(p.currentBalance)}
                          </option>
                        ))}
                      </select>

                      {selectedParty && (
                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] px-3.5 py-2.5 text-xs">
                          <div className="text-slate-600">
                            <span className="font-semibold text-slate-900">
                              {selectedParty.name}
                            </span>
                            {selectedParty.phone && ` · ${selectedParty.phone}`}
                            {selectedParty.gstin && ` · GSTIN: ${selectedParty.gstin}`}
                          </div>
                          <div className="tabular-nums font-semibold text-slate-700">
                            Current Outstanding:{' '}
                            <span className="text-[#F97316]">
                              {formatINRDisplay(selectedParty.currentBalance)}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="payment-amount"
                        className="mb-1 block text-xs font-semibold text-slate-700"
                      >
                        Payment Amount (INR){' '}
                        <span className="text-[#DC2626]">*</span>
                      </label>
                      <input
                        id="payment-amount"
                        type="text"
                        inputMode="decimal"
                        value={paymentAmountStr}
                        onChange={(e) => {
                          setPaymentAmountStr(e.target.value);
                          setFormError(null);
                        }}
                        placeholder="0.00"
                        className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2.5 text-sm font-semibold tabular-nums text-slate-900 focus:border-[#F97316] focus:outline-none"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="payment-date"
                        className="mb-1 block text-xs font-semibold text-slate-700"
                      >
                        Payment Date
                      </label>
                      <input
                        id="payment-date"
                        type="date"
                        value={paidDate}
                        onChange={(e) => setPaidDate(e.target.value)}
                        className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-[#F97316] focus:outline-none"
                      />
                    </div>

                    {/* 4-button single-row Payment Mode grid */}
                    <div className="sm:col-span-2">
                      <span className="mb-1.5 block text-xs font-semibold text-slate-700">
                        Payment Mode <span className="text-[#DC2626]">*</span>
                      </span>
                      <div
                        role="group"
                        aria-label="Payment mode"
                        className="grid grid-cols-4 gap-2"
                      >
                        {SETTLEMENT_PAYMENT_MODES.map((m) => {
                          const active = paymentMode === m.value;
                          return (
                            <button
                              key={m.value}
                              type="button"
                              onClick={() => setPaymentMode(m.value)}
                              aria-pressed={active}
                              className={`rounded-lg border px-2 py-2.5 text-center text-xs font-semibold transition-colors ${
                                active
                                  ? 'border-[#F97316] bg-[#FFF7ED] text-[#C2410C] shadow-xs'
                                  : 'border-[#E5E7EB] bg-white text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              {m.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="sm:col-span-2">
                      <label
                        htmlFor="payment-notes"
                        className="mb-1 block text-xs font-semibold text-slate-700"
                      >
                        Notes / Reference (UTR, Cheque #, Remarks)
                      </label>
                      <textarea
                        id="payment-notes"
                        rows={2}
                        maxLength={1000}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Optional payment reference or remarks..."
                        className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#F97316] focus:outline-none"
                      />
                    </div>
                  </div>
                </Card>

                {/* Allocations Card */}
                <Card className="overflow-hidden rounded-xl border-[#E5E7EB] bg-white">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E7EB] px-5 py-4">
                    <div>
                      <h2 className="text-sm font-bold text-slate-900">
                        2. Allocate to Unpaid {docPlural}
                      </h2>
                      <p className="text-[11px] text-slate-500">
                        Optional — leave unallocated to record as Advance / On-Account
                        payment
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={openDocs.length === 0}
                        onClick={handleAutoAllocateFifo}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#FED7AA] bg-[#FFF7ED] px-3 py-1.5 text-xs font-semibold text-[#C2410C] transition-colors hover:bg-[#FFEDD5] disabled:opacity-50"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>Auto-Allocate</span>
                      </button>
                      <button
                        type="button"
                        disabled={Object.keys(allocations).length === 0}
                        onClick={handleClearAllocations}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
                      >
                        <Eraser className="h-3.5 w-3.5" />
                        <span>Clear</span>
                      </button>
                    </div>
                  </div>

                  {!selectedPartyId ? (
                    <div className="px-5 py-10 text-center text-xs text-slate-500">
                      Select a {partyLabel.toLowerCase()} above to view unpaid{' '}
                      {docPlural.toLowerCase()}.
                    </div>
                  ) : docsLoading ? (
                    <div className="flex items-center justify-center gap-2 px-5 py-10 text-xs text-slate-500">
                      <Loader2 className="h-4 w-4 animate-spin text-[#F97316]" />
                      <span>Loading unpaid {docPlural.toLowerCase()}...</span>
                    </div>
                  ) : openDocs.length === 0 ? (
                    <div className="px-5 py-10 text-center text-xs text-slate-500">
                      No unpaid or partial {docPlural.toLowerCase()} found for this{' '}
                      {partyLabel.toLowerCase()}. The full payment will be recorded as
                      an Advance / On-Account settlement.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-[#E5E7EB] bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                          <tr>
                            <th className="w-10 px-4 py-2.5 text-center">Sel</th>
                            <th className="px-3 py-2.5">
                              {isReceipt ? 'Invoice #' : 'Bill #'}
                            </th>
                            <th className="px-3 py-2.5">Date</th>
                            <th className="px-3 py-2.5 text-right">Total</th>
                            <th className="px-3 py-2.5 text-right">Outstanding</th>
                            <th className="px-3 py-2.5">Status</th>
                            <th className="w-36 px-4 py-2.5 text-right">
                              Allocate (INR)
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E5E7EB]">
                          {openDocs.map((doc) => {
                            const rawVal = allocations[doc.id] ?? '';
                            const isChecked = parseMoneyInput(rawVal) > 0;
                            const rowErr = allocationMetrics.rowErrors[doc.id];
                            const statusStyle = DOCUMENT_STATUS_STYLES[doc.status];

                            return (
                              <tr
                                key={doc.id}
                                className={
                                  isChecked ? 'bg-[#FFF7ED]/50' : 'hover:bg-[#F8FAFC]'
                                }
                              >
                                <td className="px-4 py-3 text-center">
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={(e) =>
                                      handleToggleDocCheckbox(doc, e.target.checked)
                                    }
                                    aria-label={`Select ${doc.documentNumber}`}
                                    className="h-4 w-4 rounded border-[#E5E7EB] text-[#F97316] focus:ring-[#F97316]"
                                  />
                                </td>
                                <td className="px-3 py-3 font-semibold text-slate-900">
                                  {doc.documentNumber}
                                </td>
                                <td className="whitespace-nowrap px-3 py-3 text-slate-600">
                                  {formatPaymentDate(doc.date)}
                                </td>
                                <td className="tabular-nums whitespace-nowrap px-3 py-3 text-right text-slate-700">
                                  {formatINRDisplay(doc.totalAmount)}
                                </td>
                                <td className="tabular-nums whitespace-nowrap px-3 py-3 text-right font-semibold text-[#B45309]">
                                  {formatINRDisplay(doc.balanceDue)}
                                </td>
                                <td className="px-3 py-3">
                                  <span
                                    className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusStyle.badgeClass}`}
                                  >
                                    {statusStyle.label}
                                  </span>
                                </td>
                                <td className="px-4 py-3 text-right">
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    value={rawVal}
                                    onChange={(e) =>
                                      handleRowAllocationChange(doc.id, e.target.value)
                                    }
                                    aria-label={`Allocate amount for ${doc.documentNumber}`}
                                    placeholder="0.00"
                                    className={`w-28 rounded-lg border px-2.5 py-1.5 text-right text-xs font-semibold tabular-nums focus:outline-none ${
                                      rowErr
                                        ? 'border-[#DC2626] bg-[#FEF2F2] text-[#DC2626]'
                                        : 'border-[#E5E7EB] bg-white text-slate-900 focus:border-[#F97316]'
                                    }`}
                                  />
                                  {rowErr && (
                                    <p className="mt-0.5 text-[10px] text-[#DC2626]">
                                      {rowErr}
                                    </p>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Card>
              </div>

              {/* Right 4 Cols: Live Settlement Summary */}
              <div className="lg:col-span-4">
                <Card className="sticky top-20 rounded-xl border-[#E5E7EB] bg-white p-5">
                  <div className="flex items-center gap-2">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FFF7ED] text-[#F97316]">
                      <CreditCard className="h-4 w-4" />
                    </span>
                    <div>
                      <h2 className="text-sm font-bold text-slate-900">
                        Settlement Summary
                      </h2>
                      <p className="text-[11px] text-slate-500">
                        {isReceipt ? 'Customer Receipt (IN)' : 'Supplier Payout (OUT)'}
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 space-y-2.5 rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-4 text-xs">
                    <div className="flex justify-between text-slate-600">
                      <span>Payment Amount</span>
                      <span
                        data-testid="summary-payment-amount"
                        className="tabular-nums font-bold text-slate-900"
                      >
                        {formatINRDisplay(paymentAmount)}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>Total Allocated</span>
                      <span
                        data-testid="summary-allocated-amount"
                        className={`tabular-nums font-semibold ${
                          allocationMetrics.exceedsPayment
                            ? 'text-[#DC2626]'
                            : 'text-[#15803D]'
                        }`}
                      >
                        {formatINRDisplay(allocationMetrics.totalAllocated)}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-[#E5E7EB] pt-2.5 text-slate-700">
                      <span className="font-semibold">
                        Advance / On-Account Remainder
                      </span>
                      <span
                        data-testid="summary-advance-amount"
                        className="tabular-nums font-bold text-[#F97316]"
                      >
                        {formatINRDisplay(allocationMetrics.advanceRemainder)}
                      </span>
                    </div>
                  </div>

                  {allocationMetrics.exceedsPayment && (
                    <div className="mt-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[11px] font-medium text-[#DC2626]">
                      Total allocated exceeds the payment amount. Reduce allocations or
                      increase the payment amount.
                    </div>
                  )}

                  {paymentAmount > 0 &&
                    allocationMetrics.advanceRemainder > 0 &&
                    !allocationMetrics.exceedsPayment && (
                      <p className="mt-3 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-[11px] text-[#92400E]">
                        {formatINRDisplay(allocationMetrics.advanceRemainder)} will be
                        saved as unallocated advance / on-account balance.
                      </p>
                    )}

                  <div className="mt-5 space-y-2">
                    <Button
                      type="submit"
                      variant="primary"
                      disabled={
                        submitting ||
                        !isAuthenticated ||
                        allocationMetrics.hasRowErrors ||
                        allocationMetrics.exceedsPayment
                      }
                      className="w-full justify-center bg-[#F97316] py-2.5 text-xs font-semibold text-white hover:bg-[#EA580C] disabled:opacity-50"
                    >
                      {submitting ? (
                        <span className="inline-flex items-center gap-1.5">
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>Saving...</span>
                        </span>
                      ) : isReceipt ? (
                        'Record Customer Receipt'
                      ) : (
                        'Record Supplier Payout'
                      )}
                    </Button>

                    <Link
                      href="/payments"
                      className="block w-full rounded-lg border border-[#E5E7EB] bg-white py-2 text-center text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Cancel
                    </Link>
                  </div>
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

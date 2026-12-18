'use client';

import type { DashboardAlerts } from '@pl/shared';
import { Badge, Card } from '@pl/ui';
import {
  AlertTriangle,
  BellRing,
  CalendarClock,
  ChevronRight,
  PackageX,
  X,
} from 'lucide-react';
import { useState } from 'react';
import Link from 'next/link';
import { formatINRDisplay } from '@/lib/api-client';

type AlertCategory = 'stock' | 'expiry' | 'payment' | null;

export interface AlertsStackProps {
  alerts?: DashboardAlerts;
  loading?: boolean;
}

export function AlertsStack({ alerts, loading = false }: AlertsStackProps) {
  const [openCategory, setOpenCategory] = useState<AlertCategory>(null);

  const lowStock = alerts?.lowStock ?? [];
  const expiringSoon = alerts?.expiringSoon ?? [];
  const paymentReminders = alerts?.paymentReminders ?? [];

  const totalCustomerDues = paymentReminders.reduce(
    (sum, item) => sum + (Number.parseFloat(item.amountDue) || 0),
    0,
  );

  if (loading) {
    return (
      <div className="flex flex-col gap-3">
        {[0, 1, 2].map((idx) => (
          <Card key={idx} className="rounded-xl border-[#E5E7EB] bg-white p-4">
            <div className="h-16 animate-pulse rounded bg-[#F8FAFC]" />
          </Card>
        ))}
      </div>
    );
  }

  return (
    <>
      <div className="flex flex-col gap-3">
        {/* Stock Alerts */}
        <button
          type="button"
          onClick={() => setOpenCategory('stock')}
          className="group flex w-full items-center justify-between gap-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4 text-left shadow-xs transition-all hover:shadow-sm"
        >
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#FEE2E2] text-[#DC2626]">
              <PackageX className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="text-sm font-semibold text-slate-900">Stock Alerts</p>
                <span className="tabular-nums rounded-full bg-[#DC2626] px-2 py-0.5 text-[11px] font-bold text-white">
                  {lowStock.length}
                </span>
              </div>
              <p className="mt-0.5 truncate text-[11px] text-slate-600">
                {lowStock.length === 0
                  ? 'All stock above reorder level'
                  : `${lowStock.length} item${lowStock.length === 1 ? '' : 's'} low or out of stock`}
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5" />
        </button>

        {/* Expiry Alerts */}
        <button
          type="button"
          onClick={() => setOpenCategory('expiry')}
          className="group flex w-full items-center justify-between gap-3 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-4 text-left shadow-xs transition-all hover:shadow-sm"
        >
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#FEF3C7] text-[#D97706]">
              <CalendarClock className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="text-sm font-semibold text-slate-900">Expiry Alerts</p>
                <span className="tabular-nums rounded-full bg-[#D97706] px-2 py-0.5 text-[11px] font-bold text-white">
                  {expiringSoon.length}
                </span>
              </div>
              <p className="mt-0.5 truncate text-xs text-slate-600">
                {expiringSoon.length === 0
                  ? 'No batches expiring soon'
                  : `${expiringSoon.length} batch${expiringSoon.length === 1 ? '' : 'es'} nearing expiry`}
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5" />
        </button>

        {/* Payment Reminders */}
        <button
          type="button"
          onClick={() => setOpenCategory('payment')}
          className="group flex w-full items-center justify-between gap-3 rounded-xl border border-[#DDD6FE] bg-[#F5F3FF] p-4 text-left shadow-xs transition-all hover:shadow-sm"
        >
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#EDE9FE] text-[#7C3AED]">
              <BellRing className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <p className="whitespace-nowrap text-[13px] font-semibold text-slate-900">
                  Payment Reminders
                </p>
                <span className="tabular-nums rounded-full bg-[#7C3AED] px-2 py-0.5 text-[11px] font-bold text-white">
                  {paymentReminders.length}
                </span>
              </div>
              <p className="mt-0.5 truncate text-xs text-slate-600">
                Customer dues:{' '}
                <span className="tabular-nums font-semibold text-slate-900">
                  {formatINRDisplay(totalCustomerDues)}
                </span>
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5" />
        </button>
      </div>

      {/* Interactive Detail Drawer / Modal */}
      {openCategory !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[1px]"
          onClick={() => setOpenCategory(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Alert details"
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#E5E7EB] px-5 py-4">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-[#F97316]" />
                <h3 className="text-sm font-semibold text-slate-900">
                  {openCategory === 'stock' && 'Stock Alerts'}
                  {openCategory === 'expiry' && 'Expiry Alerts'}
                  {openCategory === 'payment' && 'Payment Reminders'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setOpenCategory(null)}
                aria-label="Close alert details"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-96 overflow-y-auto p-5">
              {openCategory === 'stock' &&
                (lowStock.length === 0 ? (
                  <p className="text-sm text-slate-500">
                    No low-stock or out-of-stock products right now.
                  </p>
                ) : (
                  <ul className="divide-y divide-[#E5E7EB]">
                    {lowStock.map((item) => (
                      <li
                        key={item.productId}
                        className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-900">
                            {item.name}
                          </p>
                          <p className="text-xs text-slate-500">
                            SKU: {item.sku} · Reorder at {item.reorderLevel} {item.unit}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <Badge tone={item.severity === 'out_of_stock' ? 'red' : 'amber'}>
                            {item.currentQty} {item.unit}
                          </Badge>
                        </div>
                      </li>
                    ))}
                  </ul>
                ))}

              {openCategory === 'expiry' &&
                (expiringSoon.length === 0 ? (
                  <p className="text-sm text-slate-500">
                    No batches expiring in the upcoming window.
                  </p>
                ) : (
                  <ul className="divide-y divide-[#E5E7EB]">
                    {expiringSoon.map((item) => (
                      <li
                        key={item.batchId}
                        className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-900">
                            {item.productName}
                          </p>
                          <p className="text-xs text-slate-500">
                            Batch {item.batchNumber} · {item.quantity} {item.unit}
                          </p>
                        </div>
                        <Badge tone={item.daysRemaining <= 7 ? 'red' : 'amber'}>
                          {item.daysRemaining <= 0
                            ? 'Expired'
                            : `${item.daysRemaining}d left`}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                ))}

              {openCategory === 'payment' &&
                (paymentReminders.length === 0 ? (
                  <p className="text-sm text-slate-500">
                    No overdue customer payment reminders.
                  </p>
                ) : (
                  <ul className="divide-y divide-[#E5E7EB]">
                    {paymentReminders.map((item) => (
                      <li
                        key={item.invoiceId}
                        className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-slate-900">
                            {item.partyName}
                          </p>
                          <p className="text-xs text-slate-500">
                            {item.invoiceNumber} · {item.daysOverdue}d overdue
                          </p>
                        </div>
                        <span className="tabular-nums shrink-0 text-sm font-semibold text-[#7C3AED]">
                          {formatINRDisplay(item.amountDue)}
                        </span>
                      </li>
                    ))}
                  </ul>
                ))}
              {openCategory === 'payment' && (
                <div className="mt-4 flex items-center justify-between border-t border-[#E5E7EB] pt-3">
                  <Link
                    href="/credit"
                    onClick={() => setOpenCategory(null)}
                    className="text-xs font-medium text-slate-600 hover:text-slate-900"
                  >
                    View Credit &amp; Aging
                  </Link>
                  <Link
                    href="/credit?tab=reminders"
                    onClick={() => setOpenCategory(null)}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#F97316] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#EA580C]"
                  >
                    <span>Manage Reminders</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

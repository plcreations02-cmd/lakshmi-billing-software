'use client';

import type {
  BusinessSummary,
  RecentTransaction,
  TopSellingProduct,
} from '@pl/shared';
import { Badge, Card } from '@pl/ui';
import { ArrowRight, Trophy, Wallet } from 'lucide-react';
import Link from 'next/link';
import {
  formatINRDisplay,
  type ExpenseSummaryResponse,
  type PurchaseReturnSummaryResponse,
  type SalesReturnSummaryResponse,
} from '@/lib/api-client';

export interface BottomRowProps {
  topProducts: TopSellingProduct[];
  recentTransactions: RecentTransaction[];
  businessSummary?: BusinessSummary;
  expenseSummary?: ExpenseSummaryResponse | null;
  salesReturnSummary?: SalesReturnSummaryResponse | null;
  purchaseReturnSummary?: PurchaseReturnSummaryResponse | null;
  netProfitAmount?: string;
  loading?: boolean;
  onViewAllTransactions?: () => void;
}

const STATUS_TONE: Record<
  RecentTransaction['status'],
  'green' | 'amber' | 'red' | 'blue' | 'neutral'
> = {
  PAID: 'green',
  COMPLETED: 'green',
  PARTIAL: 'amber',
  UNPAID: 'neutral',
  OVERDUE: 'red',
};

export function BottomRow({
  topProducts,
  recentTransactions,
  businessSummary,
  expenseSummary,
  salesReturnSummary,
  purchaseReturnSummary,
  netProfitAmount = '0',
  loading = false,
  onViewAllTransactions,
}: BottomRowProps) {
  return (
    <section
      aria-label="Products, Transactions, and Business Summary"
      className="grid gap-4 lg:grid-cols-12"
    >
      {/* Top Selling Products (This Month) */}
      <Card className="flex flex-col rounded-xl border-[#E5E7EB] bg-[#FFFFFF] p-5 lg:col-span-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900">
            Top Selling Products (This Month)
          </h2>
          <span className="text-xs text-slate-500">By revenue</span>
        </div>

        {loading ? (
          <div className="space-y-2.5">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-10 animate-pulse rounded bg-[#F8FAFC]" />
            ))}
          </div>
        ) : topProducts.length === 0 ? (
          <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-[#E5E7EB] bg-[#F8FAFC] p-6 text-center">
            <p className="text-xs text-slate-500">
              No product sales recorded this month yet.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E7EB] text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="pb-2 pr-3">Product</th>
                  <th className="pb-2 pr-3 text-right">Qty</th>
                  <th className="pb-2 text-right">Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB]">
                {topProducts.map((product) => (
                  <tr key={product.productId} className="hover:bg-[#F8FAFC]">
                    <td className="py-2.5 pr-3">
                      <p className="font-medium text-slate-900">{product.name}</p>
                      <p className="text-[11px] text-slate-500">
                        {product.sku}
                        {product.category ? ` · ${product.category}` : ''}
                      </p>
                    </td>
                    <td className="tabular-nums py-2.5 pr-3 text-right text-slate-700">
                      {product.quantitySold} {product.unit}
                    </td>
                    <td className="tabular-nums py-2.5 text-right font-semibold text-slate-900">
                      {formatINRDisplay(product.revenue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Recent Transactions */}
      <Card className="flex flex-col rounded-xl border-[#E5E7EB] bg-[#FFFFFF] p-5 lg:col-span-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900">
            Recent Transactions
          </h2>
          <button
            type="button"
            onClick={onViewAllTransactions}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#F97316] hover:text-[#EA580C]"
          >
            <span>View All</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {loading ? (
          <div className="space-y-2.5">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-12 animate-pulse rounded bg-[#F8FAFC]" />
            ))}
          </div>
        ) : recentTransactions.length === 0 ? (
          <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-[#E5E7EB] bg-[#F8FAFC] p-6 text-center">
            <p className="text-xs text-slate-500">
              No recent invoices, purchases, or payments yet.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[#E5E7EB]">
            {recentTransactions.map((tx) => (
              <li
                key={tx.id}
                className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-slate-900">
                    {tx.partyName}
                  </p>
                  <p className="truncate text-[11px] text-slate-500">
                    {tx.referenceNumber} · {tx.kind.replace('_', ' ')}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <span className="tabular-nums text-xs font-semibold text-slate-900">
                    {formatINRDisplay(tx.amount)}
                  </span>
                  <Badge tone={STATUS_TONE[tx.status]}>{tx.status}</Badge>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Business Summary (This Month) */}
      <Card className="flex flex-col rounded-xl border-[#E5E7EB] bg-[#FFFFFF] p-5 lg:col-span-3">
        <div className="mb-3">
          <h2 className="whitespace-nowrap text-[15px] font-semibold text-slate-900">
            Business Summary{' '}
            <span className="text-xs font-normal text-slate-500">
              (This Month)
            </span>
          </h2>
          <p className="text-xs text-slate-500">Key financial position</p>
        </div>

        {loading ? (
          <div className="space-y-2.5">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="h-8 animate-pulse rounded bg-[#F8FAFC]" />
            ))}
          </div>
        ) : (
          <div className="flex flex-1 flex-col justify-between gap-3">
            <dl className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-600">Total Invoices</dt>
                <dd className="tabular-nums font-semibold text-slate-900">
                  {businessSummary?.totalInvoices ?? 0}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-600">Total Receivable</dt>
                <dd className="tabular-nums font-semibold text-slate-900">
                  {formatINRDisplay(businessSummary?.totalReceivable ?? '0')}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-600">Total Payable</dt>
                <dd className="tabular-nums font-semibold text-slate-900">
                  {formatINRDisplay(businessSummary?.totalPayable ?? '0')}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-600">Cash &amp; Bank</dt>
                <dd className="tabular-nums font-semibold text-slate-900">
                  {formatINRDisplay(businessSummary?.cashAndBankBalance ?? '0')}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-600">Inventory Value</dt>
                <dd className="tabular-nums font-semibold text-slate-900">
                  {formatINRDisplay(businessSummary?.inventoryValue ?? '0')}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-600">This Month Expenses</dt>
                <dd
                  data-testid="dashboard-month-expenses"
                  className="tabular-nums font-semibold text-slate-900"
                >
                  {formatINRDisplay(expenseSummary?.currentMonthTotal ?? '0')}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-600">Total Expenses</dt>
                <dd
                  data-testid="dashboard-total-expenses"
                  className="tabular-nums font-semibold text-slate-900"
                >
                  {formatINRDisplay(expenseSummary?.totalExpenses ?? '0')}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-600">Sales Returns (This Month)</dt>
                <dd
                  data-testid="dashboard-month-returns"
                  className="tabular-nums font-semibold text-slate-900"
                >
                  {formatINRDisplay(salesReturnSummary?.thisMonthAmount ?? '0')}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-600">Purchase Returns (This Month)</dt>
                <dd
                  data-testid="dashboard-month-purchase-returns"
                  className="tabular-nums font-semibold text-slate-900"
                >
                  {formatINRDisplay(purchaseReturnSummary?.thisMonthAmount ?? '0')}
                </dd>
              </div>
            </dl>

            {/* Highlighted Soft-Green Net Profit Trophy Row */}
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] px-3.5 py-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#DCFCE7] text-[#16A34A]">
                  <Trophy className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-[#15803D]">Net Profit</p>
                  <p className="text-[11px] text-[#16A34A]">This Month</p>
                </div>
              </div>
              <span className="tabular-nums text-sm font-bold text-[#15803D]">
                {formatINRDisplay(netProfitAmount)}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
              <Link
                href="/credit"
                className="inline-flex items-center gap-1 font-semibold text-[#F97316] hover:text-[#EA580C]"
              >
                <span>Credit &amp; Aging Summary</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <Link
                href="/pricing"
                className="inline-flex items-center gap-1 font-semibold text-slate-700 hover:text-[#EA580C]"
              >
                <span>Pricing, Discounts &amp; Loyalty</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <Link
                href="/credit?tab=reminders"
                className="font-medium text-slate-600 hover:text-slate-900"
              >
                Reminders
              </Link>
              <Link
                href="/accounting"
                className="inline-flex items-center gap-1 font-semibold text-[#F97316] hover:text-[#EA580C]"
              >
                <span>Accounting &amp; Reports</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <Link
                href="/gst"
                className="inline-flex items-center gap-1 font-semibold text-[#F97316] hover:text-[#EA580C]"
              >
                <span>GST Reports (GSTR-1 / 3B)</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        )}
      </Card>

      {/* Expense Category Breakdown (shown when live expenses exist) */}
      {!loading &&
        expenseSummary &&
        expenseSummary.categoryBreakdown.length > 0 && (
          <Card
            data-testid="dashboard-expense-breakdown"
            className="flex flex-col rounded-xl border-[#E5E7EB] bg-[#FFFFFF] p-5 lg:col-span-12"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#FFF7ED] text-[#F97316]">
                  <Wallet className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Expense Category Breakdown
                  </h2>
                  <p className="text-xs text-slate-500">
                    Posted expenses across {expenseSummary.categoryBreakdown.length}{' '}
                    {expenseSummary.categoryBreakdown.length === 1
                      ? 'category'
                      : 'categories'}{' '}
                    · Petty Cash:{' '}
                    <span className="tabular-nums font-medium text-slate-700">
                      {formatINRDisplay(expenseSummary.pettyCashTotal)}
                    </span>
                  </p>
                </div>
              </div>
              <Link
                href="/expenses"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#F97316] hover:text-[#EA580C]"
              >
                <span>View All Expenses</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {expenseSummary.categoryBreakdown.slice(0, 8).map((item) => (
                <div
                  key={item.category}
                  className="rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-slate-900">
                      {item.category}
                    </span>
                    <span className="tabular-nums shrink-0 text-[11px] font-medium text-slate-500">
                      {item.percentage.toFixed(1)}%
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-baseline justify-between gap-2">
                    <span className="tabular-nums text-sm font-bold text-slate-900">
                      {formatINRDisplay(item.amount)}
                    </span>
                    <span className="text-[11px] text-slate-500">
                      {item.count} {item.count === 1 ? 'entry' : 'entries'}
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                    <div
                      className="h-full rounded-full bg-[#F97316]"
                      style={{
                        width: `${Math.min(100, Math.max(4, item.percentage))}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )}
    </section>
  );
}

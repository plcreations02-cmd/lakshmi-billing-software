'use client';

import type { DashboardRange, SalesTrendPoint } from '@pl/shared';
import { Card } from '@pl/ui';
import { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatINRCompact, formatINRDisplay } from '@/lib/api-client';

const RANGE_TABS: Array<{ value: DashboardRange; label: string }> = [
  { value: '7d', label: '7 Days' },
  { value: '30d', label: '30 Days' },
  { value: 'month', label: 'This Month' },
  { value: 'year', label: 'This Year' },
];

export interface SalesTrendChartProps {
  data: SalesTrendPoint[];
  range: DashboardRange;
  onRangeChange: (range: DashboardRange) => void;
  loading?: boolean;
}

export function SalesTrendChart({
  data,
  range,
  onRangeChange,
  loading = false,
}: SalesTrendChartProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const chartData = useMemo(
    () =>
      data.map((point) => ({
        label: point.label,
        date: point.date,
        sales: Number.parseFloat(point.sales) || 0,
        purchases: Number.parseFloat(point.purchases) || 0,
        invoiceCount: point.invoiceCount,
      })),
    [data],
  );

  const hasNonZero = chartData.some((d) => d.sales > 0 || d.purchases > 0);

  return (
    <Card className="flex flex-col rounded-xl border-[#E5E7EB] bg-[#FFFFFF] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Sales Trend</h2>
          <p className="text-xs text-slate-500">
            Daily revenue performance across selected period
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Sales trend range"
          className="inline-flex rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] p-0.5"
        >
          {RANGE_TABS.map((tab) => {
            const active = range === tab.value;
            return (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onRangeChange(tab.value)}
                className={
                  active
                    ? 'rounded-md bg-[#FFFFFF] px-2.5 py-1 text-xs font-semibold text-[#F97316] shadow-xs'
                    : 'rounded-md px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:text-slate-900'
                }
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-4 h-[250px] w-full">
        {loading ? (
          <div className="h-full w-full animate-pulse rounded-lg bg-[#F8FAFC]" />
        ) : !mounted ? (
          <div className="h-full w-full rounded-lg bg-[#F8FAFC]" />
        ) : chartData.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center rounded-lg border border-dashed border-[#E5E7EB] bg-[#F8FAFC] px-4 text-center">
            <p className="text-sm font-medium text-slate-700">No sales trend data yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Create your first invoice or sign in to view live sales trends.
            </p>
          </div>
        ) : (
          <div className="relative h-full w-full">
            <ResponsiveContainer width="100%" height={250} minWidth={0}>
              <AreaChart
                data={chartData}
                margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="lakshmiSalesGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#F97316" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#F97316" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E5E7EB" />
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#64748B', fontSize: 11 }}
                  dy={6}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(val: number) => formatINRCompact(val)}
                  tick={{ fill: '#64748B', fontSize: 11 }}
                  width={54}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: '10px',
                    border: '1px solid #E5E7EB',
                    boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)',
                    fontSize: '12px',
                  }}
                  formatter={(value) => [
                    formatINRDisplay(Number(value ?? 0)),
                    'Sales',
                  ]}
                  labelStyle={{ fontWeight: 600, color: '#0F172A' }}
                />
                <Area
                  type="monotone"
                  dataKey="sales"
                  stroke="#F97316"
                  strokeWidth={2.5}
                  fillOpacity={1}
                  fill="url(#lakshmiSalesGradient)"
                  dot={{
                    r: 4,
                    fill: '#FFFFFF',
                    stroke: '#F97316',
                    strokeWidth: 2,
                  }}
                  activeDot={{
                    r: 5.5,
                    fill: '#F97316',
                    stroke: '#FFFFFF',
                    strokeWidth: 2,
                  }}
                />
              </AreaChart>
            </ResponsiveContainer>
            {!hasNonZero && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <span className="rounded-full border border-[#E5E7EB] bg-white/90 px-3 py-1 text-xs font-medium text-slate-500 shadow-xs">
                  ₹0 recorded in this period
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}

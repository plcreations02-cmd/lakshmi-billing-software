'use client';

import type { PaymentModeBreakdown, PaymentModeKey } from '@pl/shared';
import { Card } from '@pl/ui';
import { useEffect, useMemo, useState } from 'react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { formatINRDisplay } from '@/lib/api-client';

const MODE_COLORS: Record<PaymentModeKey, string> = {
  UPI: '#F97316',
  CASH: '#16A34A',
  CARD: '#2563EB',
  CREDIT: '#7C3AED',
  BANK_TRANSFER: '#0EA5E9',
};

const MODE_LABELS: Record<PaymentModeKey, string> = {
  UPI: 'UPI',
  CASH: 'Cash',
  CARD: 'Card',
  CREDIT: 'Credit',
  BANK_TRANSFER: 'Bank Transfer',
};

const DEFAULT_MODES: PaymentModeKey[] = ['UPI', 'CASH', 'CARD', 'CREDIT', 'BANK_TRANSFER'];

export interface PaymentModeDonutProps {
  breakdown?: PaymentModeBreakdown;
  loading?: boolean;
}

export function PaymentModeDonut({ breakdown, loading = false }: PaymentModeDonutProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const totalAmount = breakdown?.totalAmount ?? '0';
  const numericTotal = Number.parseFloat(totalAmount) || 0;

  const slices = useMemo(() => {
    const byMode = new Map((breakdown?.slices ?? []).map((s) => [s.mode, s]));
    return DEFAULT_MODES.map((mode) => {
      const existing = byMode.get(mode);
      return {
        mode,
        label: existing?.label || MODE_LABELS[mode],
        amount: existing?.amount ?? '0',
        numericAmount: Number.parseFloat(existing?.amount ?? '0') || 0,
        percentage: existing?.percentage ?? 0,
        color: MODE_COLORS[mode],
      };
    });
  }, [breakdown]);

  const activeSlices = slices.filter((s) => s.numericAmount > 0);
  const pieData =
    activeSlices.length > 0
      ? activeSlices
      : [{ mode: 'EMPTY', label: 'No collections', numericAmount: 1, color: '#E5E7EB' }];

  return (
    <Card className="flex flex-col rounded-xl border-[#E5E7EB] bg-[#FFFFFF] p-5">
      <div>
        <h2 className="text-base font-semibold text-slate-900">
          Sales by Payment Mode
        </h2>
        <p className="text-xs text-slate-500">Collection split across payment channels</p>
      </div>

      {loading ? (
        <div className="mt-4 h-[250px] animate-pulse rounded-lg bg-[#F8FAFC]" />
      ) : (
        <div className="mt-4 flex flex-1 flex-col justify-between gap-4">
          <div className="relative mx-auto h-[170px] w-full max-w-[200px]">
            {mounted ? (
              <ResponsiveContainer width="100%" height={170} minWidth={0}>
                <PieChart>
                  <Pie
                    data={pieData}
                    dataKey="numericAmount"
                    nameKey="label"
                    cx="50%"
                    cy="50%"
                    innerRadius={52}
                    outerRadius={74}
                    paddingAngle={activeSlices.length > 1 ? 2 : 0}
                    stroke="none"
                  >
                    {pieData.map((entry) => (
                      <Cell key={entry.mode} fill={entry.color} />
                    ))}
                  </Pie>
                  {numericTotal > 0 && (
                    <Tooltip
                      formatter={(value) => formatINRDisplay(Number(value ?? 0))}
                      contentStyle={{
                        borderRadius: '8px',
                        border: '1px solid #E5E7EB',
                        fontSize: '12px',
                      }}
                    />
                  )}
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full w-full rounded-full bg-[#F8FAFC]" />
            )}

            {/* Centered Total */}
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-[11px] font-medium text-slate-500">Total</span>
              <span className="tabular-nums text-sm font-bold text-slate-900">
                {formatINRDisplay(totalAmount)}
              </span>
            </div>
          </div>

          {/* Legend */}
          <ul className="space-y-2 border-t border-[#E5E7EB] pt-3">
            {slices.map((slice) => (
              <li
                key={slice.mode}
                className="flex items-center justify-between gap-2 text-xs"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: slice.color }}
                  />
                  <span className="truncate font-medium text-slate-700">
                    {slice.label}
                  </span>
                </div>
                <div className="tabular-nums flex shrink-0 items-center gap-2">
                  <span className="text-slate-400">
                    {slice.percentage.toFixed(0)}%
                  </span>
                  <span className="font-semibold text-slate-900">
                    {formatINRDisplay(slice.amount)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

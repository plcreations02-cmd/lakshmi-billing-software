'use client';

import type { KpiKey, KpiMetric } from '@pl/shared';
import {
  ArrowDownRight,
  ArrowUpRight,
  CreditCard,
  Minus,
  ShoppingBag,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { formatINRDisplay } from '@/lib/api-client';

interface KpiCardStyle {
  defaultTitle: string;
  icon: LucideIcon;
  cardBg: string;
  cardBorder: string;
  iconBg: string;
  accentText: string;
  barColor: string;
}

const KPI_STYLE_MAP: Record<KpiKey, KpiCardStyle> = {
  sales: {
    defaultTitle: "Today's Sales",
    icon: TrendingUp,
    cardBg: 'bg-[#F0FDF4]',
    cardBorder: 'border-[#BBF7D0]',
    iconBg: 'bg-[#DCFCE7] text-[#16A34A]',
    accentText: 'text-[#16A34A]',
    barColor: 'bg-[#16A34A]',
  },
  purchases: {
    defaultTitle: "Today's Purchases",
    icon: ShoppingBag,
    cardBg: 'bg-[#EFF6FF]',
    cardBorder: 'border-[#BFDBFE]',
    iconBg: 'bg-[#DBEAFE] text-[#2563EB]',
    accentText: 'text-[#2563EB]',
    barColor: 'bg-[#2563EB]',
  },
  grossProfit: {
    defaultTitle: 'Gross Profit',
    icon: CreditCard,
    cardBg: 'bg-[#FFFBEB]',
    cardBorder: 'border-[#FDE68A]',
    iconBg: 'bg-[#FEF3C7] text-[#D97706]',
    accentText: 'text-[#D97706]',
    barColor: 'bg-[#D97706]',
  },
  outstanding: {
    defaultTitle: 'Total Outstanding',
    icon: Wallet,
    cardBg: 'bg-[#F5F3FF]',
    cardBorder: 'border-[#DDD6FE]',
    iconBg: 'bg-[#EDE9FE] text-[#7C3AED]',
    accentText: 'text-[#7C3AED]',
    barColor: 'bg-[#7C3AED]',
  },
};

const KPI_ORDER: KpiKey[] = ['sales', 'purchases', 'grossProfit', 'outstanding'];

export interface KpiRowProps {
  kpis?: KpiMetric[];
  loading?: boolean;
}

export function KpiRow({ kpis = [], loading = false }: KpiRowProps) {
  const byKey = new Map(kpis.map((item) => [item.key, item]));

  return (
    <section
      aria-label="Key Performance Indicators"
      className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
    >
      {KPI_ORDER.map((key) => {
        const style = KPI_STYLE_MAP[key];
        const metric = byKey.get(key);
        const Icon = style.icon;
        const amountText = formatINRDisplay(metric?.amount ?? '0');
        const changePct = metric?.changePercent ?? null;
        const trend = metric?.trend ?? 'flat';
        const title = metric?.label || style.defaultTitle;

        if (loading) {
          return (
            <div
              key={key}
              className={`rounded-xl border ${style.cardBorder} ${style.cardBg} p-4 shadow-xs`}
            >
              <div className="flex items-start justify-between">
                <div className="space-y-2">
                  <div className="h-3.5 w-24 animate-pulse rounded bg-slate-200/80" />
                  <div className="h-7 w-32 animate-pulse rounded bg-slate-200/80" />
                </div>
                <div className="h-10 w-10 animate-pulse rounded-full bg-slate-200/80" />
              </div>
              <div className="mt-4 flex items-center justify-between">
                <div className="h-3 w-20 animate-pulse rounded bg-slate-200/80" />
                <div className="h-4 w-8 animate-pulse rounded bg-slate-200/80" />
              </div>
            </div>
          );
        }

        const barHeights =
          trend === 'up'
            ? ['h-2', 'h-3.5', 'h-5']
            : trend === 'down'
              ? ['h-5', 'h-3.5', 'h-2']
              : ['h-3', 'h-3', 'h-3'];

        return (
          <div
            key={key}
            className={`rounded-xl border ${style.cardBorder} ${style.cardBg} p-4 shadow-xs transition-shadow hover:shadow-sm`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-slate-600">{title}</p>
                <p className="tabular-nums mt-1.5 truncate text-2xl font-bold tracking-tight text-slate-900">
                  {amountText}
                </p>
              </div>
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${style.iconBg}`}
              >
                <Icon className="h-5 w-5" />
              </div>
            </div>

            <div className="mt-3.5 flex items-end justify-between gap-2">
              <div className="flex items-center gap-1 text-xs font-medium">
                {trend === 'up' && (
                  <span className="inline-flex items-center gap-0.5 text-[#16A34A]">
                    <ArrowUpRight className="h-3.5 w-3.5" />
                    <span className="tabular-nums">
                      {changePct !== null ? `+${changePct.toFixed(1)}%` : '0.0%'}
                    </span>
                  </span>
                )}
                {trend === 'down' && (
                  <span className="inline-flex items-center gap-0.5 text-[#DC2626]">
                    <ArrowDownRight className="h-3.5 w-3.5" />
                    <span className="tabular-nums">
                      {changePct !== null ? `${changePct.toFixed(1)}%` : '0.0%'}
                    </span>
                  </span>
                )}
                {trend === 'flat' && (
                  <span className="inline-flex items-center gap-0.5 text-slate-500">
                    <Minus className="h-3.5 w-3.5" />
                    <span className="tabular-nums">
                      {changePct !== null ? `${changePct.toFixed(1)}%` : '0.0%'}
                    </span>
                  </span>
                )}
                <span className="text-[11px] text-slate-500">
                  {metric?.subtitle || 'vs previous'}
                </span>
              </div>

              {/* 3-bar mini sparkline */}
              <div className="flex items-end gap-1" aria-hidden="true">
                {barHeights.map((heightClass, idx) => (
                  <span
                    key={idx}
                    className={`w-1.5 rounded-t-xs ${style.barColor} ${
                      idx === 2 ? 'opacity-100' : idx === 1 ? 'opacity-70' : 'opacity-45'
                    } ${heightClass}`}
                  />
                ))}
              </div>
            </div>
          </div>
        );
      })}
    </section>
  );
}

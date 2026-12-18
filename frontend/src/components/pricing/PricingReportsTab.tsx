'use client';

import { Card } from '@pl/ui';
import { Award, BarChart3, Percent, Tag, Users } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  formatINRDisplay,
  getLoyaltyReportsSummary,
  type LoyaltyReportsSummary,
} from '@/lib/api-client';

export interface PricingReportsTabProps {
  isAuthenticated: boolean;
  onError: (msg: string | null) => void;
}

export function PricingReportsTab({
  isAuthenticated,
  onError,
}: PricingReportsTabProps) {
  const [loading, setLoading] = useState(false);
  const [summary, setSummary] = useState<LoyaltyReportsSummary | null>(null);

  const loadSummary = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    try {
      const data = await getLoyaltyReportsSummary();
      setSummary(data);
    } catch (err) {
      onError(
        err instanceof Error
          ? err.message
          : 'Failed to load pricing & loyalty reports.',
      );
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, onError]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Pricing, Discount &amp; Loyalty Reports
          </h2>
          <p className="text-xs text-slate-500">
            Live operational summary of pricing tiers, discount usage, and loyalty
            points circulation.
          </p>
        </div>
      </div>

      {!isAuthenticated ? (
        <Card className="border border-[#E5E7EB] bg-white p-6 text-center text-xs text-slate-500">
          Sign in to view pricing, discount, and loyalty analytics.
        </Card>
      ) : loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-28 animate-pulse rounded-xl border border-[#E5E7EB] bg-white"
            />
          ))}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card className="border border-[#E5E7EB] bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">
                Active Pricing Tiers
              </span>
              <Tag className="h-4 w-4 text-[#EA580C]" />
            </div>
            <p className="tabular-nums mt-2 text-2xl font-bold text-slate-900">
              {summary?.activePricingTiersCount ?? 0}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              {summary?.customersWithTierCount ?? 0} customers assigned
            </p>
          </Card>

          <Card className="border border-[#E5E7EB] bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">
                Active Discount Rules
              </span>
              <Percent className="h-4 w-4 text-[#EA580C]" />
            </div>
            <p className="tabular-nums mt-2 text-2xl font-bold text-slate-900">
              {summary?.activeDiscountRulesCount ?? 0}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              This month:{' '}
              {formatINRDisplay(summary?.totalDiscountGivenThisMonth ?? '0')}
            </p>
          </Card>

          <Card className="border border-[#E5E7EB] bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">
                Outstanding Loyalty Points
              </span>
              <Award className="h-4 w-4 text-[#EA580C]" />
            </div>
            <p className="tabular-nums mt-2 text-2xl font-bold text-slate-900">
              {(summary?.totalOutstandingPoints ?? 0).toLocaleString('en-IN')}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              Earned: {(summary?.totalPointsEarned ?? 0).toLocaleString('en-IN')} ·
              Redeemed:{' '}
              {(summary?.totalPointsRedeemed ?? 0).toLocaleString('en-IN')}
            </p>
          </Card>

          <Card className="border border-[#E5E7EB] bg-white p-4 shadow-xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-500">
                Loyalty Value Redeemed
              </span>
              <BarChart3 className="h-4 w-4 text-[#16A34A]" />
            </div>
            <p className="tabular-nums mt-2 text-2xl font-bold text-[#15803D]">
              {formatINRDisplay(summary?.totalLoyaltyDiscountValue ?? '0')}
            </p>
            <p className="mt-1 flex items-center gap-1 text-[11px] text-slate-500">
              <Users className="h-3 w-3" />
              <span>
                {summary?.enrolledCustomersCount ?? 0} enrolled customers
              </span>
            </p>
          </Card>
        </div>
      )}
    </div>
  );
}

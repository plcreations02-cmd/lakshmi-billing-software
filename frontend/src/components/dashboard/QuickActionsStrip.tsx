'use client';

import { Card } from '@pl/ui';
import {
  ArrowDownLeft,
  ArrowUpRight,
  BarChart3,
  FilePlus2,
  PackagePlus,
  ShoppingCart,
  Truck,
  UserPlus,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

interface QuickActionTile {
  label: string;
  icon: LucideIcon;
  tileClass: string;
  iconClass: string;
}

const QUICK_ACTIONS: QuickActionTile[] = [
  {
    label: 'New Bill',
    icon: FilePlus2,
    tileClass: 'bg-[#FFF7ED] border-[#FED7AA] hover:bg-[#FFEDD5]',
    iconClass: 'bg-[#F97316] text-white',
  },
  {
    label: 'New Purchase',
    icon: ShoppingCart,
    tileClass: 'bg-[#EFF6FF] border-[#BFDBFE] hover:bg-[#DBEAFE]',
    iconClass: 'bg-[#2563EB] text-white',
  },
  {
    label: 'Add Product',
    icon: PackagePlus,
    tileClass: 'bg-[#F0FDF4] border-[#BBF7D0] hover:bg-[#DCFCE7]',
    iconClass: 'bg-[#16A34A] text-white',
  },
  {
    label: 'Add Customer',
    icon: UserPlus,
    tileClass: 'bg-[#F5F3FF] border-[#DDD6FE] hover:bg-[#EDE9FE]',
    iconClass: 'bg-[#7C3AED] text-white',
  },
  {
    label: 'Add Supplier',
    icon: Truck,
    tileClass: 'bg-[#FFFBEB] border-[#FDE68A] hover:bg-[#FEF3C7]',
    iconClass: 'bg-[#D97706] text-white',
  },
  {
    label: 'Receive Payment',
    icon: ArrowDownLeft,
    tileClass: 'bg-[#ECFDF5] border-[#A7F3D0] hover:bg-[#D1FAE5]',
    iconClass: 'bg-[#059669] text-white',
  },
  {
    label: 'Make Payment',
    icon: ArrowUpRight,
    tileClass: 'bg-[#FEF2F2] border-[#FECACA] hover:bg-[#FEE2E2]',
    iconClass: 'bg-[#DC2626] text-white',
  },
  {
    label: 'View Reports',
    icon: BarChart3,
    tileClass: 'bg-[#F0F9FF] border-[#BAE6FD] hover:bg-[#E0F2FE]',
    iconClass: 'bg-[#0284C7] text-white',
  },
];

export interface QuickActionsStripProps {
  onActionClick: (label: string) => void;
}

export function QuickActionsStrip({ onActionClick }: QuickActionsStripProps) {
  return (
    <Card className="rounded-xl border-[#E5E7EB] bg-[#FFFFFF] p-5">
      <div className="mb-3.5 flex items-center justify-between">
        <h2 className="text-base font-semibold text-slate-900">Quick Actions</h2>
        <span className="text-xs text-slate-500">One-click workflows</span>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
        {QUICK_ACTIONS.map((action) => {
          const Icon = action.icon;
          return (
            <button
              key={action.label}
              type="button"
              onClick={() => onActionClick(action.label)}
              className={`flex flex-col items-center justify-center gap-2 rounded-xl border p-3 text-center transition-colors ${action.tileClass}`}
            >
              <span
                className={`flex h-9 w-9 items-center justify-center rounded-lg shadow-xs ${action.iconClass}`}
              >
                <Icon className="h-4 w-4" />
              </span>
              <span className="text-xs font-semibold text-slate-800">
                {action.label}
              </span>
            </button>
          );
        })}
      </div>
    </Card>
  );
}

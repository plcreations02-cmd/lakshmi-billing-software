'use client';

import type { BranchSummary } from '@pl/shared';
import {
  BarChart3,
  Bell,
  BookOpen,
  Building2,
  Calculator,
  ChevronRight,
  CreditCard,
  FileCheck2,
  LayoutDashboard,
  Package,
  Receipt,
  Settings,
  ShieldAlert,
  ShoppingBag,
  Store,
  Tag,
  Truck,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

export interface SidebarNavItem {
  label: string;
  icon: LucideIcon;
  hasChevron?: boolean;
  href?: string;
}

export const SIDEBAR_NAV_ITEMS: SidebarNavItem[] = [
  { label: 'Dashboard', icon: LayoutDashboard, href: '/' },
  { label: 'Sales & Billing', icon: Receipt, hasChevron: true, href: '/sales' },
  { label: 'Purchases', icon: ShoppingBag, hasChevron: true, href: '/purchases' },
  { label: 'Inventory', icon: Package, hasChevron: true, href: '/inventory' },
  { label: 'Customers', icon: Users, hasChevron: true, href: '/customers' },
  { label: 'Suppliers', icon: Truck, hasChevron: true, href: '/suppliers' },
  { label: 'Khata / Ledger', icon: BookOpen, hasChevron: true },
  { label: 'Payments', icon: CreditCard, hasChevron: true, href: '/payments' },
  { label: 'Credit & Aging', icon: ShieldAlert, hasChevron: true, href: '/credit' },
  { label: 'Pricing & Loyalty', icon: Tag, hasChevron: true, href: '/pricing' },
  { label: 'Expenses', icon: Wallet, hasChevron: true, href: '/expenses' },
  { label: 'Accounting', icon: Calculator, hasChevron: true, href: '/accounting' },
  { label: 'GST & Compliance', icon: FileCheck2, hasChevron: true, href: '/gst' },
  { label: 'Distributors', icon: Store, hasChevron: true },
  { label: 'Salesmen', icon: UserCheck, hasChevron: true },
  { label: 'Branches & Warehouses', icon: Building2, hasChevron: true },
  { label: 'Reports', icon: BarChart3, hasChevron: true },
  { label: 'Notifications', icon: Bell, hasChevron: true, href: '/notifications' },
  { label: 'Settings', icon: Settings, hasChevron: true },
];

export interface SidebarProps {
  activeNav: string;
  onSelectNav: (label: string) => void;
  businessName: string;
  branches: BranchSummary[];
  activeBranchId?: string;
  onBranchChange: (branchId: string) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  desktopCollapsed?: boolean;
}

export function Sidebar({
  activeNav,
  onSelectNav,
  businessName,
  branches,
  activeBranchId,
  onBranchChange,
  mobileOpen,
  onCloseMobile,
  desktopCollapsed = false,
}: SidebarProps) {
  const pathname = usePathname();
  const activeBranch =
    branches.find((b) => b.id === activeBranchId) ??
    branches.find((b) => b.isDefault) ??
    branches[0];

  const routeActiveLabel =
    pathname === '/sales' || pathname?.startsWith('/sales/')
      ? 'Sales & Billing'
      : pathname === '/purchases' || pathname?.startsWith('/purchases/')
        ? 'Purchases'
        : pathname === '/inventory' || pathname?.startsWith('/inventory/')
          ? 'Inventory'
          : pathname === '/customers' || pathname?.startsWith('/customers/')
            ? 'Customers'
            : pathname === '/suppliers' || pathname?.startsWith('/suppliers/')
              ? 'Suppliers'
              : pathname === '/payments' || pathname?.startsWith('/payments/')
                ? 'Payments'
                : pathname === '/credit' || pathname?.startsWith('/credit/')
                  ? 'Credit & Aging'
                  : pathname === '/pricing' || pathname?.startsWith('/pricing/')
                    ? 'Pricing & Loyalty'
                    : pathname === '/expenses' || pathname?.startsWith('/expenses/')
                      ? 'Expenses'
                      : pathname === '/accounting' || pathname?.startsWith('/accounting/')
                        ? 'Accounting'
                        : pathname === '/gst' || pathname?.startsWith('/gst/')
                          ? 'GST & Compliance'
                          : pathname === '/notifications' || pathname?.startsWith('/notifications/')
                            ? 'Notifications'
                            : null;

  const branchLabel = activeBranch?.name || 'Main Branch';

  const navContent = (
    <div className="flex h-full w-[244px] flex-col bg-[#121212] text-white">
      {/* Brand Lockup */}
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#F97316] text-base font-bold text-white shadow-sm">
            L
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold tracking-wide text-white">
              LAKSHMI
            </p>
            <p className="truncate text-[11px] text-[#A1A1AA]">
              Billing &amp; Business Suite
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="rounded-md p-1 text-[#A1A1AA] hover:bg-white/10 hover:text-white lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* 16-item Navigation */}
      <nav
        aria-label="Primary Navigation"
        className="flex-1 space-y-0.5 overflow-y-auto px-2.5 py-3"
      >
        {SIDEBAR_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = routeActiveLabel
            ? routeActiveLabel === item.label
            : activeNav === item.label;
          const className = isActive
            ? 'flex w-full items-center justify-between rounded-lg bg-[#F97316] px-3 py-2 text-left text-[13px] font-medium text-white shadow-xs transition-colors'
            : 'flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-[13px] font-medium text-[#A1A1AA] transition-colors hover:bg-white/5 hover:text-white';

          const content = (
            <>
              <span className="flex min-w-0 items-center gap-2.5">
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              {item.hasChevron && (
                <ChevronRight
                  className={`h-3.5 w-3.5 shrink-0 ${
                    isActive ? 'text-white/90' : 'text-[#71717A]'
                  }`}
                />
              )}
            </>
          );

          if (item.href) {
            return (
              <Link
                key={item.label}
                href={item.href}
                onClick={() => {
                  onSelectNav(item.label);
                  onCloseMobile();
                }}
                aria-current={isActive ? 'page' : undefined}
                className={className}
              >
                {content}
              </Link>
            );
          }

          return (
            <button
              key={item.label}
              type="button"
              onClick={() => {
                onSelectNav(item.label);
                onCloseMobile();
              }}
              aria-current={isActive ? 'page' : undefined}
              className={className}
            >
              {content}
            </button>
          );
        })}
      </nav>

      {/* Bottom Branch Switcher Card */}
      <div className="border-t border-white/10 p-3">
        <div className="rounded-xl border border-white/10 bg-[#171717] p-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F97316]/15 text-xs font-bold text-[#F97316]">
              {businessName.slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-white">
                {businessName}
              </p>
              <p className="truncate text-[11px] text-[#A1A1AA]">{branchLabel}</p>
            </div>
          </div>

          {branches.length > 0 ? (
            <div className="mt-2.5">
              <label htmlFor="sidebar-branch-select" className="sr-only">
                Active Branch
              </label>
              <select
                id="sidebar-branch-select"
                value={activeBranch?.id ?? ''}
                onChange={(e) => onBranchChange(e.target.value)}
                className="w-full rounded-md border border-white/10 bg-[#121212] px-2 py-1.5 text-xs text-white focus:border-[#F97316] focus:outline-none"
              >
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                    {branch.city ? ` (${branch.city})` : ''}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="mt-2 flex items-center justify-between text-[11px] text-[#A1A1AA]">
              <span>Active Branch</span>
              <span className="font-medium text-white/90">Main Branch</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      {!desktopCollapsed && (
        <aside className="no-print sticky top-0 hidden h-screen w-[244px] shrink-0 lg:block">
          {navContent}
        </aside>
      )}

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex h-full w-[244px] shrink-0 shadow-xl">
            {navContent}
          </aside>
        </div>
      )}
    </>
  );
}

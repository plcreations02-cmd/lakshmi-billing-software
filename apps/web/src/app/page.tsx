import { formatINR } from '@pl/shared';
import { Badge, Button, Card } from '@pl/ui';
import {
  BarChart3,
  Bell,
  Boxes,
  CreditCard,
  FileText,
  HelpCircle,
  LayoutDashboard,
  Package,
  Plus,
  Printer,
  Receipt,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  TrendingUp,
  User,
  Users,
  Wallet,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

interface NavItem {
  label: string;
  icon: LucideIcon;
  active?: boolean;
}

interface NavGroup {
  heading: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    heading: 'Overview',
    items: [{ label: 'Dashboard', icon: LayoutDashboard, active: true }],
  },
  {
    heading: 'Sales & Billing',
    items: [
      { label: 'Invoices', icon: Receipt },
      { label: 'Quotations', icon: FileText },
      { label: 'Parties & Customers', icon: Users },
    ],
  },
  {
    heading: 'Inventory & Purchases',
    items: [
      { label: 'Products & Stock', icon: Package },
      { label: 'Purchases', icon: ShoppingBag },
      { label: 'Suppliers', icon: Boxes },
    ],
  },
  {
    heading: 'Finance & Reports',
    items: [
      { label: 'Payments & Ledger', icon: Wallet },
      { label: 'GST Reports', icon: BarChart3 },
      { label: 'Settings', icon: Settings },
    ],
  },
];

interface KpiSlot {
  title: string;
  icon: LucideIcon;
  accentClass: string;
  iconBgClass: string;
  tone: 'green' | 'blue' | 'amber' | 'purple';
}

const KPI_SLOTS: KpiSlot[] = [
  {
    title: 'Total Sales',
    icon: TrendingUp,
    accentClass: 'text-[#16A34A]',
    iconBgClass: 'bg-[#DCFCE7] text-[#16A34A]',
    tone: 'green',
  },
  {
    title: 'Total Purchases',
    icon: ShoppingBag,
    accentClass: 'text-[#2563EB]',
    iconBgClass: 'bg-[#DBEAFE] text-[#2563EB]',
    tone: 'blue',
  },
  {
    title: 'Gross Profit',
    icon: CreditCard,
    accentClass: 'text-[#D97706]',
    iconBgClass: 'bg-[#FEF3C7] text-[#D97706]',
    tone: 'amber',
  },
  {
    title: 'Outstanding',
    icon: Wallet,
    accentClass: 'text-[#7C3AED]',
    iconBgClass: 'bg-[#EDE9FE] text-[#7C3AED]',
    tone: 'purple',
  },
];

export default function HomePage() {
  const zeroAmount = formatINR(0);

  return (
    <div className="flex min-h-screen bg-[#F8FAFC]">
      {/* Left Dark Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col bg-[#121212] text-white md:flex">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#F97316] text-sm font-bold text-white">
              PL
            </div>
            <div>
              <p className="text-sm font-bold tracking-tight text-white">PL CREATIONS®</p>
              <p className="text-[11px] text-[#A1A1AA]">Billing &amp; Business Suite</p>
            </div>
          </div>
        </div>

        <nav aria-label="Primary Navigation" className="flex-1 space-y-6 overflow-y-auto px-3 py-5">
          {NAV_GROUPS.map((group) => (
            <div key={group.heading}>
              <p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-wider text-[#A1A1AA]">
                {group.heading}
              </p>
              <ul className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  if (item.active) {
                    return (
                      <li key={item.label}>
                        <span
                          aria-current="page"
                          className="flex items-center justify-between rounded-lg bg-[#F97316] px-3 py-2 text-sm font-medium text-white"
                        >
                          <span className="flex items-center gap-2.5">
                            <Icon className="h-4 w-4 shrink-0" />
                            <span>{item.label}</span>
                          </span>
                        </span>
                      </li>
                    );
                  }

                  return (
                    <li key={item.label}>
                      <button
                        type="button"
                        disabled
                        aria-disabled="true"
                        title="Available in Prompts 2–30"
                        className="flex w-full cursor-not-allowed items-center justify-between rounded-lg px-3 py-2 text-left text-sm font-medium text-[#A1A1AA] opacity-75"
                      >
                        <span className="flex items-center gap-2.5">
                          <Icon className="h-4 w-4 shrink-0" />
                          <span>{item.label}</span>
                        </span>
                        <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-[#A1A1AA]">
                          Soon
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="border-t border-white/10 px-4 py-3">
          <div className="flex items-center justify-between rounded-lg bg-[#171717] px-3 py-2">
            <span className="text-xs text-[#A1A1AA]">Build Stage</span>
            <span className="rounded bg-[#F97316]/20 px-2 py-0.5 text-[11px] font-medium text-[#F97316]">
              Prompt 1 Shell
            </span>
          </div>
        </div>
      </aside>

      {/* Main Content Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-10 flex h-16 items-center justify-between gap-4 border-b border-[#E5E7EB] bg-[#FFFFFF] px-4 sm:px-6">
          <div className="flex items-center gap-3 md:hidden">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#F97316] text-xs font-bold text-white">
              PL
            </div>
            <span className="text-sm font-bold text-slate-900">PL CREATIONS®</span>
          </div>

          <div className="relative hidden max-w-md flex-1 sm:block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              readOnly
              disabled
              aria-label="Global search"
              placeholder="Search bills, parties, products..."
              title="Available in Prompts 2–30"
              className="w-full cursor-not-allowed rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] py-2 pl-9 pr-16 text-sm text-slate-500 placeholder:text-slate-400"
            />
            <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-[#E5E7EB] bg-white px-1.5 py-0.5 text-[11px] font-medium text-slate-500">
              Ctrl+K
            </kbd>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <Button
              variant="primary"
              disabled
              title="Available in Sales & Invoicing prompt"
              className="bg-[#F97316] text-white"
            >
              <Plus className="h-4 w-4" />
              <span>New Bill</span>
            </Button>

            <div className="flex items-center gap-1 border-l border-[#E5E7EB] pl-2 sm:pl-3">
              <button
                type="button"
                disabled
                aria-label="Print"
                title="Available in later prompts"
                className="cursor-not-allowed rounded-lg p-2 text-slate-400"
              >
                <Printer className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled
                aria-label="Notifications"
                title="Available in later prompts"
                className="cursor-not-allowed rounded-lg p-2 text-slate-400"
              >
                <Bell className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled
                aria-label="Help"
                title="Available in later prompts"
                className="cursor-not-allowed rounded-lg p-2 text-slate-400"
              >
                <HelpCircle className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled
                aria-label="Profile"
                title="Available in later prompts"
                className="cursor-not-allowed rounded-lg p-2 text-slate-400"
              >
                <User className="h-4 w-4" />
              </button>
            </div>
          </div>
        </header>

        {/* Main Canvas */}
        <main className="flex-1 space-y-6 p-4 sm:p-6">
          {/* Prompt 1 Foundation Shell Banner */}
          <Card className="rounded-xl border-[#E5E7EB] bg-[#FFFFFF] p-5">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div className="flex items-start gap-3.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-orange-50 text-[#F97316]">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-base font-semibold text-slate-900">
                      Prompt 1 Foundation Shell
                    </h1>
                    <Badge tone="brand">Verification Gates Active</Badge>
                  </div>
                  <p className="text-sm text-slate-600">
                    Prompt 1 Shell — Foundation &amp; Verification Gates Active. Business modules,
                    live KPIs, and ledgers will populate in Prompts 2–30.
                  </p>
                </div>
              </div>
            </div>
          </Card>

          {/* 4 KPI Slot Cards (Empty-State Skeletons) */}
          <section aria-label="KPI Summary Slots" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {KPI_SLOTS.map((slot) => {
              const Icon = slot.icon;
              return (
                <Card key={slot.title} className="rounded-xl border-[#E5E7EB] bg-[#FFFFFF] p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                        {slot.title}
                      </p>
                      <p className={`tabular-nums text-2xl font-bold ${slot.accentClass}`}>
                        {zeroAmount}
                      </p>
                    </div>
                    <div className={`flex h-10 w-10 items-center justify-center rounded-lg ${slot.iconBgClass}`}>
                      <Icon className="h-5 w-5" />
                    </div>
                  </div>
                  <div className="mt-4 flex items-center justify-between border-t border-[#E5E7EB] pt-3">
                    <Badge tone={slot.tone}>Awaiting Prompt 2–26 data</Badge>
                  </div>
                </Card>
              );
            })}
          </section>

          {/* Empty-State Module Placeholders */}
          <section
            aria-label="Upcoming Module Slots"
            className="grid gap-4 lg:grid-cols-3"
          >
            <Card className="rounded-xl border-[#E5E7EB] bg-[#FFFFFF] p-5 lg:col-span-2">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">Sales Trend &amp; Analytics</h2>
                <Badge tone="neutral">Prompt 2–30</Badge>
              </div>
              <div className="mt-4 flex h-44 items-center justify-center rounded-lg border border-dashed border-[#E5E7EB] bg-[#F8FAFC] px-4 text-center">
                <p className="text-sm text-slate-500">
                  Revenue charts and payment mode breakdowns will render here once Sales &amp;
                  Ledger modules are wired.
                </p>
              </div>
            </Card>

            <Card className="rounded-xl border-[#E5E7EB] bg-[#FFFFFF] p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">Recent Transactions</h2>
                <Badge tone="neutral">Prompt 2–30</Badge>
              </div>
              <div className="mt-4 flex h-44 items-center justify-center rounded-lg border border-dashed border-[#E5E7EB] bg-[#F8FAFC] px-4 text-center">
                <p className="text-sm text-slate-500">
                  No ledger entries yet. Invoices, receipts, and stock alerts will appear here.
                </p>
              </div>
            </Card>
          </section>
        </main>
      </div>
    </div>
  );
}

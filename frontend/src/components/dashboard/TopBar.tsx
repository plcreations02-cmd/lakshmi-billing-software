'use client';

import type { DashboardSearchHit } from '@pl/shared';
import {
  Bell,
  ChevronDown,
  HelpCircle,
  LogIn,
  LogOut,
  Menu,
  Plus,
  Printer,
  Search,
  User,
  UserPlus,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { formatINRDisplay, getUnreadNotificationCount } from '@/lib/api-client';

export interface TopBarProps {
  onToggleSidebar: () => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  searchHits: DashboardSearchHit[];
  searchLoading: boolean;
  isAuthenticated: boolean;
  userEmail?: string | null;
  businessName: string;
  alertCount: number;
  onNewBill?: () => void;
  onPrint: () => void;
  onBellClick?: () => void;
  onHelpClick: () => void;
  onOpenAuth: (mode: 'login' | 'register') => void;
  onSignOut: () => void;
  onSelectSearchHit?: (hit: DashboardSearchHit) => void;
}

export function TopBar({
  onToggleSidebar,
  searchQuery,
  onSearchChange,
  searchHits,
  searchLoading,
  isAuthenticated,
  userEmail,
  businessName,
  alertCount,
  onNewBill,
  onPrint,
  onBellClick,
  onHelpClick,
  onOpenAuth,
  onSignOut,
  onSelectSearchHit,
}: TopBarProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const profileContainerRef = useRef<HTMLDivElement>(null);

  const [searchFocused, setSearchFocused] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [unreadNotifications, setUnreadNotifications] = useState(0);

  useEffect(() => {
    if (!isAuthenticated) {
      setUnreadNotifications(0);
      return;
    }
    let cancelled = false;
    void getUnreadNotificationCount()
      .then((res) => {
        if (!cancelled) {
          setUnreadNotifications(res.unreadCount);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setUnreadNotifications(0);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        setSearchFocused(true);
      } else if (e.key === 'Escape') {
        setSearchFocused(false);
        setProfileOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(e.target as Node)
      ) {
        setSearchFocused(false);
      }
      if (
        profileContainerRef.current &&
        !profileContainerRef.current.contains(e.target as Node)
      ) {
        setProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const showSearchDropdown = searchFocused && searchQuery.trim().length > 0;

  return (
    <header className="no-print sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-[#E5E7EB] bg-[#FFFFFF] px-4 sm:px-6">
      {/* Left: Sidebar Toggle + Search */}
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <button
          type="button"
          onClick={onToggleSidebar}
          aria-label="Toggle sidebar"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E5E7EB] bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
        >
          <Menu className="h-4 w-4" />
        </button>

        <div ref={searchContainerRef} className="relative max-w-md flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            ref={inputRef}
            type="search"
            value={searchQuery}
            onChange={(e) => {
              onSearchChange(e.target.value);
              setSearchFocused(true);
            }}
            onFocus={() => setSearchFocused(true)}
            aria-label="Search for products, customers, invoices"
            placeholder="Search for products, customers, invoices..."
            className="w-full rounded-lg border border-[#E5E7EB] bg-[#F8FAFC] py-2 pl-9 pr-16 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#F97316] focus:bg-white focus:outline-none"
          />
          <kbd className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded border border-[#E5E7EB] bg-white px-1.5 py-0.5 text-[11px] font-medium text-slate-500 sm:inline-block">
            Ctrl + K
          </kbd>

          {showSearchDropdown && (
            <div className="absolute left-0 right-0 top-full z-40 mt-1.5 overflow-hidden rounded-xl border border-[#E5E7EB] bg-white shadow-lg">
              {!isAuthenticated ? (
                <div className="px-4 py-3 text-xs text-slate-500">
                  Sign in to search live products, customers, and invoices.
                </div>
              ) : searchLoading ? (
                <div className="px-4 py-3 text-xs text-slate-500">
                  Searching {businessName}...
                </div>
              ) : searchHits.length === 0 ? (
                <div className="px-4 py-3 text-xs text-slate-500">
                  No matches found for &ldquo;{searchQuery.trim()}&rdquo;.
                </div>
              ) : (
                <ul className="max-h-72 divide-y divide-[#E5E7EB] overflow-y-auto">
                  {searchHits.map((hit) => (
                    <li key={`${hit.entityType}-${hit.id}`}>
                      <button
                        type="button"
                        onClick={() => {
                          setSearchFocused(false);
                          onSelectSearchHit?.(hit);
                        }}
                        className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-[#F8FAFC]"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="rounded bg-orange-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[#F97316]">
                              {hit.entityType}
                            </span>
                            <span className="truncate text-sm font-medium text-slate-900">
                              {hit.title}
                            </span>
                          </div>
                          {hit.subtitle && (
                            <p className="mt-0.5 truncate text-xs text-slate-500">
                              {hit.subtitle}
                            </p>
                          )}
                        </div>
                        {hit.amount && (
                          <span className="tabular-nums shrink-0 text-xs font-semibold text-slate-900">
                            {formatINRDisplay(hit.amount)}
                          </span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Right: + New Bill split button & Utility Icons */}
      <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
        <Link
          href="/sales/pos"
          title="POS Quick Billing"
          className="inline-flex items-center gap-1 rounded-lg border border-[#121212] bg-[#121212] px-2.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-slate-800"
        >
          <span>POS</span>
        </Link>
        <div className="inline-flex items-stretch overflow-hidden rounded-lg bg-[#F97316] text-white shadow-xs">
          <Link
            href="/sales/new"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium transition-colors hover:bg-[#EA580C]"
          >
            <Plus className="h-4 w-4" />
            <span className="hidden sm:inline">New Bill</span>
          </Link>
          <button
            type="button"
            onClick={() => {
              if (onNewBill) {
                onNewBill();
              }
              router.push('/sales/new');
            }}
            aria-label="More billing actions"
            className="border-l border-white/20 px-1.5 transition-colors hover:bg-[#EA580C]"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="hidden items-center gap-1 border-l border-[#E5E7EB] pl-2 sm:flex">
          <button
            type="button"
            onClick={onPrint}
            aria-label="Print dashboard"
            title="Print"
            className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            <Printer className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              if (onBellClick) {
                onBellClick();
              } else {
                router.push('/notifications');
              }
            }}
            aria-label="Notifications"
            title={
              unreadNotifications > 0
                ? `Notifications (${unreadNotifications} unread)`
                : 'Notifications & Alerts'
            }
            className="relative rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            <Bell className="h-4 w-4" />
            {unreadNotifications > 0 ? (
              <span className="absolute -right-0.5 -top-0.5 inline-flex min-w-[16px] items-center justify-center rounded-full bg-[#F97316] px-1 text-[10px] font-bold leading-4 text-white ring-2 ring-white">
                {unreadNotifications > 99 ? '99+' : unreadNotifications}
              </span>
            ) : alertCount > 0 ? (
              <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#DC2626] ring-2 ring-white" />
            ) : null}
          </button>

          <button
            type="button"
            onClick={onHelpClick}
            aria-label="Help"
            title="Keyboard shortcuts & help"
            className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            <HelpCircle className="h-4 w-4" />
          </button>
        </div>

        {/* Profile / Account Menu */}
        <div ref={profileContainerRef} className="relative">
          <button
            type="button"
            onClick={() => setProfileOpen((prev) => !prev)}
            className="flex items-center gap-2 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-left transition-colors hover:bg-slate-50"
          >
            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-orange-50 text-xs font-bold text-[#F97316]">
              <User className="h-3.5 w-3.5" />
            </div>
            <div className="hidden text-left md:block">
              <p className="text-xs font-semibold leading-tight text-slate-900">
                Lakshmi Billing
              </p>
              <p className="max-w-[120px] truncate text-[11px] leading-tight text-slate-500">
                {isAuthenticated ? userEmail || businessName : 'Sign In'}
              </p>
            </div>
            <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
          </button>

          {profileOpen && (
            <div className="absolute right-0 top-full z-40 mt-1.5 w-56 overflow-hidden rounded-xl border border-[#E5E7EB] bg-white py-1.5 shadow-lg">
              {isAuthenticated ? (
                <>
                  <div className="border-b border-[#E5E7EB] px-3.5 py-2">
                    <p className="truncate text-xs font-semibold text-slate-900">
                      {businessName}
                    </p>
                    <p className="truncate text-[11px] text-slate-500">
                      {userEmail || 'Authenticated Session'}
                    </p>
                  </div>
                  <Link
                    href="/notifications"
                    onClick={() => setProfileOpen(false)}
                    className="flex w-full items-center justify-between gap-2 px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <span className="flex items-center gap-2">
                      <Bell className="h-3.5 w-3.5 text-[#F97316]" />
                      <span>Notifications</span>
                    </span>
                    {unreadNotifications > 0 && (
                      <span className="rounded-full bg-orange-100 px-1.5 py-0.5 text-[10px] font-semibold text-[#EA580C]">
                        {unreadNotifications}
                      </span>
                    )}
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      onSignOut();
                    }}
                    className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-xs font-medium text-[#DC2626] hover:bg-red-50"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Sign Out</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      onOpenAuth('login');
                    }}
                    className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <LogIn className="h-3.5 w-3.5 text-[#F97316]" />
                    <span>Sign In</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      onOpenAuth('register');
                    }}
                    className="flex w-full items-center gap-2 px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <UserPlus className="h-3.5 w-3.5 text-[#2563EB]" />
                    <span>Register Owner / Business</span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

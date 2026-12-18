'use client';

import { Badge, Button, Card } from '@pl/ui';
import {
  Edit2,
  FolderTree,
  Loader2,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ApiClientError,
  createAccountingAccount,
  deleteAccountingAccount,
  formatINRDisplay,
  listAccountingAccounts,
  updateAccountingAccount,
  type AccountCategory,
  type AccountingAccount,
  type NormalBalance,
} from '@/lib/api-client';
import {
  ACCOUNT_CATEGORIES,
  CATEGORY_BADGE_TONE,
  CATEGORY_DEFAULT_NORMAL_BALANCE,
  CATEGORY_LABELS,
} from './accounting-helpers';

interface ChartOfAccountsTabProps {
  isAuthenticated: boolean;
  onAccountsChanged: () => void;
  onViewLedger: (accountId: string) => void;
}

export function ChartOfAccountsTab({
  isAuthenticated,
  onAccountsChanged,
  onViewLedger,
}: ChartOfAccountsTabProps) {
  const [accounts, setAccounts] = useState<AccountingAccount[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | AccountCategory>('ALL');
  const [activeFilter, setActiveFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<AccountingAccount | null>(null);
  const [formCode, setFormCode] = useState('');
  const [formName, setFormName] = useState('');
  const [formCategory, setFormCategory] = useState<AccountCategory>('EXPENSE');
  const [formSubType, setFormSubType] = useState('');
  const [formNormalBalance, setFormNormalBalance] = useState<NormalBalance>('DEBIT');
  const [formParentId, setFormParentId] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formIsActive, setFormIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadAccounts = useCallback(async () => {
    if (!isAuthenticated) {
      setAccounts([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await listAccountingAccounts({ includeHierarchy: true });
      setAccounts(res.items);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : 'Failed to load Chart of Accounts',
      );
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  const flattenedAccounts = useMemo(() => {
    const byParent = new Map<string | null, AccountingAccount[]>();
    const idSet = new Set(accounts.map((a) => a.id));
    for (const acc of accounts) {
      const key = acc.parentId && idSet.has(acc.parentId) ? acc.parentId : null;
      const list = byParent.get(key) ?? [];
      list.push(acc);
      byParent.set(key, list);
    }

    const result: Array<{ account: AccountingAccount; depth: number }> = [];
    const visit = (parentId: string | null, depth: number) => {
      const children = byParent.get(parentId) ?? [];
      children.sort((a, b) => a.code.localeCompare(b.code));
      for (const child of children) {
        result.push({ account: child, depth });
        visit(child.id, depth + 1);
      }
    };
    visit(null, 0);
    return result;
  }, [accounts]);

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return flattenedAccounts.filter(({ account }) => {
      if (categoryFilter !== 'ALL' && account.category !== categoryFilter) {
        return false;
      }
      if (activeFilter === 'ACTIVE' && !account.isActive) return false;
      if (activeFilter === 'INACTIVE' && account.isActive) return false;
      if (q) {
        const hay = `${account.code} ${account.name} ${account.subType ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [flattenedAccounts, search, categoryFilter, activeFilter]);

  const openCreateModal = () => {
    setEditingAccount(null);
    setFormCode('');
    setFormName('');
    setFormCategory('EXPENSE');
    setFormSubType('');
    setFormNormalBalance('DEBIT');
    setFormParentId('');
    setFormDescription('');
    setFormIsActive(true);
    setModalError(null);
    setModalOpen(true);
  };

  const openEditModal = (account: AccountingAccount) => {
    setEditingAccount(account);
    setFormCode(account.code);
    setFormName(account.name);
    setFormCategory(account.category);
    setFormSubType(account.subType ?? '');
    setFormNormalBalance(account.normalBalance);
    setFormParentId(account.parentId ?? '');
    setFormDescription(account.description ?? '');
    setFormIsActive(account.isActive);
    setModalError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formCode.trim() || !formName.trim()) {
      setModalError('Account code and name are required.');
      return;
    }
    setSaving(true);
    setModalError(null);
    try {
      if (editingAccount) {
        await updateAccountingAccount(editingAccount.id, {
          code: formCode.trim(),
          name: formName.trim(),
          category: formCategory,
          subType: formSubType.trim() || null,
          normalBalance: formNormalBalance,
          parentId: formParentId || null,
          description: formDescription.trim() || null,
          isActive: formIsActive,
        });
        setNotice(`Updated account ${formCode.trim()} — ${formName.trim()}`);
      } else {
        await createAccountingAccount({
          code: formCode.trim(),
          name: formName.trim(),
          category: formCategory,
          subType: formSubType.trim() || undefined,
          normalBalance: formNormalBalance,
          parentId: formParentId || null,
          description: formDescription.trim() || undefined,
          isActive: formIsActive,
        });
        setNotice(`Created account ${formCode.trim()} — ${formName.trim()}`);
      }
      setModalOpen(false);
      await loadAccounts();
      onAccountsChanged();
    } catch (err) {
      setModalError(
        err instanceof ApiClientError ? err.message : 'Failed to save account',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (account: AccountingAccount) => {
    setDeletingId(account.id);
    setError(null);
    setNotice(null);
    try {
      await deleteAccountingAccount(account.id);
      setNotice(`Deleted account ${account.code} — ${account.name}`);
      await loadAccounts();
      onAccountsChanged();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Cannot delete account (it may be a system account or have posted journal lines).',
      );
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FolderTree className="h-4 w-4 text-[#EA580C]" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Chart of Accounts
              </h2>
              <p className="text-xs text-slate-500">
                Manage hierarchical ledger accounts across Assets, Liabilities, Equity, Income &amp; Expenses.
              </p>
            </div>
          </div>
          {isAuthenticated && (
            <Button onClick={openCreateModal} className="text-xs">
              <Plus className="h-3.5 w-3.5" />
              <span>New Account</span>
            </Button>
          )}
        </div>

        {/* Filters */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by code, name, or sub-type..."
              className="w-full rounded-md border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#EA580C] focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'ALL' | AccountCategory)}
            className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
          >
            <option value="ALL">All Categories</option>
            {ACCOUNT_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {CATEGORY_LABELS[cat]}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by active status"
            value={activeFilter}
            onChange={(e) =>
              setActiveFilter(e.target.value as 'ALL' | 'ACTIVE' | 'INACTIVE')
            }
            className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
          >
            <option value="ALL">All Statuses</option>
            <option value="ACTIVE">Active Only</option>
            <option value="INACTIVE">Inactive Only</option>
          </select>
        </div>
      </Card>

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="rounded p-0.5 hover:bg-red-100"
            aria-label="Dismiss error"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {notice && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-700">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="rounded p-0.5 hover:bg-emerald-100"
            aria-label="Dismiss notice"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Accounts Table */}
      <Card className="overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center gap-2 p-10 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-[#EA580C]" />
            <span>Loading Chart of Accounts...</span>
          </div>
        ) : filteredAccounts.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            {isAuthenticated
              ? 'No accounts match the selected filters.'
              : 'Sign in to view and manage your Chart of Accounts.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-[#F8FAFC] text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Account Name</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Normal</th>
                  <th className="px-4 py-3 text-right">Balance</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredAccounts.map(({ account, depth }) => (
                  <tr key={account.id} className="hover:bg-[#F8FAFC]">
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs font-semibold text-slate-800">
                      {account.code}
                    </td>
                    <td className="px-4 py-2.5">
                      <div
                        className="flex items-center gap-2"
                        style={{ paddingLeft: `${depth * 18}px` }}
                      >
                        {depth > 0 && (
                          <span className="text-slate-300" aria-hidden="true">
                            └
                          </span>
                        )}
                        <div>
                          <button
                            type="button"
                            onClick={() => onViewLedger(account.id)}
                            className="font-medium text-slate-900 hover:text-[#EA580C] hover:underline"
                          >
                            {account.name}
                          </button>
                          {account.isSystem && (
                            <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                              System
                            </span>
                          )}
                          {account.subType && (
                            <p className="text-[11px] text-slate-500">{account.subType}</p>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5">
                      <Badge tone={CATEGORY_BADGE_TONE[account.category]}>
                        {CATEGORY_LABELS[account.category]}
                      </Badge>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-slate-600">
                      {account.normalBalance}
                    </td>
                    <td className="tabular-nums whitespace-nowrap px-4 py-2.5 text-right font-semibold text-slate-900">
                      {account.currentBalance !== undefined
                        ? formatINRDisplay(account.currentBalance)
                        : formatINRDisplay(account.openingBalance ?? '0')}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5">
                      <Badge tone={account.isActive ? 'green' : 'neutral'}>
                        {account.isActive ? 'Active' : 'Inactive'}
                      </Badge>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(account)}
                          aria-label={`Edit ${account.name}`}
                          className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(account)}
                          disabled={deletingId === account.id || account.isSystem}
                          aria-label={`Delete ${account.name}`}
                          title={
                            account.isSystem
                              ? 'System accounts cannot be deleted'
                              : 'Delete account'
                          }
                          className="rounded p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {deletingId === account.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Create / Edit Account Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editingAccount ? 'Edit Account' : 'Create Account'}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <Card className="w-full max-w-lg p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-semibold text-slate-900">
                {editingAccount ? 'Edit Account' : 'Create New Account'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="mt-4 space-y-3">
              {modalError && (
                <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {modalError}
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="coa-code"
                    className="mb-1 block text-xs font-medium text-slate-700"
                  >
                    Account Code *
                  </label>
                  <input
                    id="coa-code"
                    type="text"
                    required
                    value={formCode}
                    onChange={(e) => setFormCode(e.target.value)}
                    placeholder="e.g. 5210"
                    className="w-full rounded-md border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="coa-category"
                    className="mb-1 block text-xs font-medium text-slate-700"
                  >
                    Category *
                  </label>
                  <select
                    id="coa-category"
                    value={formCategory}
                    onChange={(e) => {
                      const cat = e.target.value as AccountCategory;
                      setFormCategory(cat);
                      if (!editingAccount) {
                        setFormNormalBalance(CATEGORY_DEFAULT_NORMAL_BALANCE[cat]);
                      }
                    }}
                    disabled={Boolean(editingAccount?.isSystem)}
                    className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none disabled:bg-slate-50"
                  >
                    {ACCOUNT_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {CATEGORY_LABELS[cat]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="coa-name"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Account Name *
                </label>
                <input
                  id="coa-name"
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="e.g. Freight & Logistics Expense"
                  className="w-full rounded-md border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="coa-normal"
                    className="mb-1 block text-xs font-medium text-slate-700"
                  >
                    Normal Balance
                  </label>
                  <select
                    id="coa-normal"
                    value={formNormalBalance}
                    onChange={(e) =>
                      setFormNormalBalance(e.target.value as NormalBalance)
                    }
                    className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
                  >
                    <option value="DEBIT">DEBIT</option>
                    <option value="CREDIT">CREDIT</option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="coa-parent"
                    className="mb-1 block text-xs font-medium text-slate-700"
                  >
                    Parent Account (Optional)
                  </label>
                  <select
                    id="coa-parent"
                    value={formParentId}
                    onChange={(e) => setFormParentId(e.target.value)}
                    className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
                  >
                    <option value="">None (Top-Level)</option>
                    {accounts
                      .filter((a) => a.id !== editingAccount?.id)
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.code} — {a.name}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="coa-subtype"
                    className="mb-1 block text-xs font-medium text-slate-700"
                  >
                    Sub-Type (Optional)
                  </label>
                  <input
                    id="coa-subtype"
                    type="text"
                    value={formSubType}
                    onChange={(e) => setFormSubType(e.target.value)}
                    placeholder="e.g. OPERATING_EXPENSE"
                    className="w-full rounded-md border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
                  />
                </div>
                <div className="flex items-end pb-2">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={formIsActive}
                      onChange={(e) => setFormIsActive(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-[#EA580C] focus:ring-[#EA580C]"
                    />
                    <span>Active Account</span>
                  </label>
                </div>
              </div>

              <div>
                <label
                  htmlFor="coa-desc"
                  className="mb-1 block text-xs font-medium text-slate-700"
                >
                  Description (Optional)
                </label>
                <textarea
                  id="coa-desc"
                  rows={2}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  className="w-full rounded-md border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-[#EA580C] focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3">
                <Button
                  variant="secondary"
                  onClick={() => setModalOpen(false)}
                  className="text-xs"
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={saving} className="text-xs">
                  {saving ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <span>{editingAccount ? 'Save Changes' : 'Create Account'}</span>
                  )}
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}
    </div>
  );
}

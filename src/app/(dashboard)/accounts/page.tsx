'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Wallet,
  Building2,
  CreditCard,
  Smartphone,
  Plus,
  ArrowUpRight,
  ArrowDownRight,
  Archive,
  RefreshCw,
  Trash2,
  Edit,
  Eye,
  AlertCircle,
  X,
  Layers,
} from 'lucide-react';
import { AccountType, Currency } from '@/types/enums';
import { CustomSelect } from '@/components/ui/CustomSelect';

interface RecentTxItem {
  _id: string;
  description: string;
  transactionDate: string;
  type: string;
  amount?: { toString: () => string } | string;
}

interface AccountData {
  _id: string;
  name: string;
  accountType: AccountType;
  currency: Currency;
  openingBalance: string;
  currentBalance: string;
  institutionName?: string;
  accountNumberLast4?: string;
  description?: string;
  color?: string;
  icon?: string;
  isActive: boolean;
  isArchived: boolean;
  creditCardSummary?: {
    creditLimit: string | null;
    outstandingBalance: string;
    availableCredit: string | null;
    utilizationPercentage: number | null;
    statementBalance: string | null;
    minimumAmountDue: string | null;
    statementDayOfMonth: number | null;
    paymentDueDayOfMonth: number | null;
  };
  createdAt: string;
  updatedAt: string;
}

interface AccountSummary {
  totalAssets: string;
  totalLiabilities: string;
  netLiquidBalance: string;
  accountCount: number;
  byType: Record<AccountType, { count: number; totalBalance: string }>;
}

const ACCOUNT_TYPE_ICONS: Record<AccountType, React.ElementType> = {
  [AccountType.BANK_ACCOUNT]: Building2,
  [AccountType.CASH]: Wallet,
  [AccountType.DIGITAL_WALLET]: Smartphone,
  [AccountType.CREDIT_CARD]: CreditCard,
};

const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  [AccountType.BANK_ACCOUNT]: 'Bank Account',
  [AccountType.CASH]: 'Physical Cash',
  [AccountType.DIGITAL_WALLET]: 'Digital Wallet',
  [AccountType.CREDIT_CARD]: 'Credit Card',
};

export default function AccountsPage() {
  const [accounts, setAccounts] = useState<AccountData[]>([]);
  const [summary, setSummary] = useState<AccountSummary | null>(null);
  const [selectedTypeFilter, setSelectedTypeFilter] = useState<string>('ALL');
  const [showArchived, setShowArchived] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Modal States
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [activeAccount, setActiveAccount] = useState<AccountData | null>(null);
  const [accountHistory, setAccountHistory] = useState<RecentTxItem[]>([]);

  // Form State
  const [formData, setFormData] = useState({
    name: '',
    accountType: AccountType.BANK_ACCOUNT,
    currency: Currency.INR,
    openingBalance: '0.00',
    institutionName: '',
    accountNumberLast4: '',
    description: '',
    color: '#10B981',
    icon: 'landmark',
  });
  const [editCreditLimit, setEditCreditLimit] = useState('');
  const [editStatementDay, setEditStatementDay] = useState('');
  const [editPaymentDueDay, setEditPaymentDueDay] = useState('');
  const [invertBalanceSign, setInvertBalanceSign] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const fetchAccounts = useCallback(async () => {
    try {
      const queryParams = new URLSearchParams();
      if (selectedTypeFilter !== 'ALL') {
        queryParams.set('accountType', selectedTypeFilter);
      }
      if (showArchived) {
        queryParams.set('includeArchived', 'true');
      }

      const res = await fetch(`/api/v1/accounts?${queryParams.toString()}`);
      const data = await res.json();

      if (data.success && data.data) {
        setAccounts(data.data.accounts);
        setSummary(data.data.summary);
      } else {
        setErrorMessage(data?.error?.message || 'Failed to load accounts');
      }
    } catch {
      setErrorMessage('Network error while connecting to WealthOS API.');
    } finally {
      setIsLoading(false);
    }
  }, [selectedTypeFilter, showArchived]);

  useEffect(() => {
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchAccounts().then(() => {
      if (!active) return;
    });
    return () => {
      active = false;
    };
  }, [fetchAccounts]);

  const handleOpenCreate = () => {
    setFormData({
      name: '',
      accountType: AccountType.BANK_ACCOUNT,
      currency: Currency.INR,
      openingBalance: '0.00',
      institutionName: '',
      accountNumberLast4: '',
      description: '',
      color: '#10B981',
      icon: 'landmark',
    });
    setFormError(null);
    setIsCreateModalOpen(true);
  };

  const handleOpenEdit = (acc: AccountData) => {
    setActiveAccount(acc);
    setFormData({
      name: acc.name,
      accountType: acc.accountType,
      currency: acc.currency,
      openingBalance: acc.openingBalance,
      institutionName: acc.institutionName || '',
      accountNumberLast4: acc.accountNumberLast4 || '',
      description: acc.description || '',
      color: acc.color || '#10B981',
      icon: acc.icon || 'landmark',
    });
    setEditCreditLimit(acc.creditCardSummary?.creditLimit || '');
    setEditStatementDay(
      acc.creditCardSummary?.statementDayOfMonth ? String(acc.creditCardSummary.statementDayOfMonth) : ''
    );
    setEditPaymentDueDay(
      acc.creditCardSummary?.paymentDueDayOfMonth ? String(acc.creditCardSummary.paymentDueDayOfMonth) : ''
    );
    setInvertBalanceSign(true);
    setFormError(null);
    setIsEditModalOpen(true);
  };

  const handleOpenDetails = async (acc: AccountData) => {
    setActiveAccount(acc);
    setIsDetailsModalOpen(true);
    try {
      const res = await fetch(`/api/v1/accounts/${acc._id}`);
      const data = await res.json();
      if (data.success && data.data) {
        setActiveAccount(data.data.account);
        setAccountHistory(data.data.recentTransactions || []);
      }
    } catch {
      // Keep existing data
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setFormError(null);

    try {
      const res = await fetch('/api/v1/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...formData,
          accountNumberLast4: formData.accountNumberLast4 || undefined,
          institutionName: formData.institutionName || undefined,
          description: formData.description || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        setFormError(data?.error?.message || 'Failed to create account');
        return;
      }

      setIsCreateModalOpen(false);
      fetchAccounts();
    } catch {
      setFormError('Failed to communicate with WealthOS server.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeAccount) return;
    setIsSubmitting(true);
    setFormError(null);

    try {
      const isCategoryFlip =
        (activeAccount.accountType === AccountType.CREDIT_CARD) !==
        (formData.accountType === AccountType.CREDIT_CARD);

      const payload: Record<string, unknown> = {
        name: formData.name,
        accountType: formData.accountType,
        institutionName: formData.institutionName || undefined,
        accountNumberLast4: formData.accountNumberLast4 || undefined,
        description: formData.description || undefined,
        color: formData.color,
        icon: formData.icon,
      };

      if (isCategoryFlip) {
        payload.invertBalanceSign = invertBalanceSign;
      }

      if (formData.accountType === AccountType.CREDIT_CARD) {
        payload.creditCardDetails = {
          creditLimit: editCreditLimit.trim() ? editCreditLimit.trim() : null,
          statementDayOfMonth: editStatementDay.trim() ? Number(editStatementDay.trim()) : null,
          paymentDueDayOfMonth: editPaymentDueDay.trim() ? Number(editPaymentDueDay.trim()) : null,
        };
      }

      const res = await fetch(`/api/v1/accounts/${activeAccount._id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        setFormError(data?.error?.message || 'Failed to update account');
        return;
      }

      setIsEditModalOpen(false);
      fetchAccounts();
    } catch {
      setFormError('Failed to communicate with WealthOS server.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleArchive = async (acc: AccountData) => {
    try {
      const res = await fetch(`/api/v1/accounts/${acc._id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isArchived: !acc.isArchived }),
      });
      const data = await res.json();
      if (data.success) {
        fetchAccounts();
      } else {
        alert(data?.error?.message || 'Failed to update archive status');
      }
    } catch {
      alert('Network error updating account');
    }
  };

  const handleDeleteAccount = async () => {
    if (!activeAccount) return;
    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/v1/accounts/${activeAccount._id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (data.success) {
        setIsDeleteModalOpen(false);
        setActiveAccount(null);
        fetchAccounts();
      } else {
        setFormError(data?.error?.message || 'Cannot delete account with existing transactions.');
      }
    } catch {
      setFormError('Network error deleting account');
    } finally {
      setIsSubmitting(false);
    }
  };

  const formatCurrency = (val: string | number, curr: Currency = Currency.INR) => {
    const num = Number(val);
    const sign = num < 0 ? '-' : '';
    const formatted = new Intl.NumberFormat(curr === Currency.INR ? 'en-IN' : 'en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(Math.abs(num));
    const symbol = curr === Currency.INR ? '₹' : curr;
    return `${sign}${symbol} ${formatted}`;
  };

  return (
    <div className="p-6 sm:p-8 space-y-8 max-w-7xl mx-auto w-full">
      {/* Top Header & Add Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white flex items-center gap-3">
            <span>Accounts & Liquid Assets</span>
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30">
              {accounts.length} Total
            </span>
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Manage your bank deposits, cash holdings, digital wallets, and credit cards with deterministic balance reconciliation.
          </p>
        </div>

        <button
          onClick={handleOpenCreate}
          className="inline-flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold px-4 py-2.5 rounded-xl shadow-lg shadow-blue-600/20 text-sm transition-all cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Add Account</span>
        </button>
      </div>

      {errorMessage && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-sm flex items-center gap-3">
          <AlertCircle className="w-5 h-5 text-rose-400 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Financial Position Summary Cards */}
      {summary && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Total Liquid Assets */}
          <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between text-slate-400 text-xs font-semibold uppercase tracking-wider">
              <span>Total Liquid Assets</span>
              <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-400">
                <ArrowUpRight className="w-4 h-4" />
              </div>
            </div>
            <p className="text-2xl font-bold text-white tracking-tight">
              {formatCurrency(summary.totalAssets)}
            </p>
            <p className="text-xs text-slate-400">
              Bank accounts, physical cash & wallets
            </p>
          </div>

          {/* Credit Card Liabilities */}
          <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between text-slate-400 text-xs font-semibold uppercase tracking-wider">
              <span>Card Liabilities</span>
              <div className="p-1.5 rounded-lg bg-rose-500/10 text-rose-400">
                <ArrowDownRight className="w-4 h-4" />
              </div>
            </div>
            <p className="text-2xl font-bold text-rose-300 tracking-tight">
              {formatCurrency(summary.totalLiabilities)}
            </p>
            <p className="text-xs text-slate-400">
              Outstanding credit card balances owed
            </p>
          </div>

          {/* Net Liquid Position */}
          <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between text-slate-400 text-xs font-semibold uppercase tracking-wider">
              <span>Net Liquid Position</span>
              <div className="p-1.5 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400">
                <Layers className="w-4 h-4" />
              </div>
            </div>
            <p className="text-2xl font-bold text-emerald-400 tracking-tight">
              {formatCurrency(summary.netLiquidBalance)}
            </p>
            <p className="text-xs text-slate-400">
              Assets minus card liabilities
            </p>
          </div>

          {/* Accounts Breakdown */}
          <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between text-slate-400 text-xs font-semibold uppercase tracking-wider">
              <span>Account Types</span>
              <div className="p-1.5 rounded-lg bg-blue-500/10 text-blue-400">
                <Wallet className="w-4 h-4" />
              </div>
            </div>
            <div className="flex items-center gap-2 text-xs font-medium text-slate-300 pt-1">
              <span>{summary.byType.BANK_ACCOUNT.count} Banks</span>
              <span>•</span>
              <span>{summary.byType.CREDIT_CARD.count} Cards</span>
              <span>•</span>
              <span>{summary.byType.DIGITAL_WALLET.count + summary.byType.CASH.count} Wallets</span>
            </div>
            <p className="text-xs text-slate-400">Active portfolio accounts</p>
          </div>
        </div>
      )}

      {/* Filter Tabs Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
          {['ALL', AccountType.BANK_ACCOUNT, AccountType.CREDIT_CARD, AccountType.DIGITAL_WALLET, AccountType.CASH].map(
            (type) => (
              <button
                key={type}
                onClick={() => setSelectedTypeFilter(type)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${selectedTypeFilter === type
                  ? 'bg-blue-600 text-white shadow-md shadow-blue-600/20'
                  : 'bg-white dark:bg-[#111827] text-slate-400 hover:text-slate-200 border border-slate-200 dark:border-slate-800'
                  }`}
              >
                {type === 'ALL' ? 'All Accounts' : ACCOUNT_TYPE_LABELS[type as AccountType]}
              </button>
            )
          )}
        </div>

        <label className="flex items-center gap-2 text-xs text-slate-400 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
            className="rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-blue-600 focus:ring-blue-500/30"
          />
          <span>Show Archived Accounts</span>
        </label>
      </div>

      {/* Account Cards Grid */}
      {isLoading ? (
        <div className="p-16 flex flex-col items-center justify-center text-slate-400 gap-3">
          <RefreshCw className="w-6 h-6 animate-spin text-blue-600 dark:text-blue-400" />
          <p className="text-sm font-medium">Reconciling account ledgers...</p>
        </div>
      ) : accounts.length === 0 ? (
        <div className="p-12 text-center rounded-2xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-slate-800/80 border border-slate-700 flex items-center justify-center text-slate-400 mx-auto">
            <Wallet className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-white">No accounts found</h3>
            <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
              Get started by linking your first bank account, cash wallet, or credit card to begin tracking balances.
            </p>
          </div>
          <button
            onClick={handleOpenCreate}
            className="inline-flex items-center gap-2 text-xs font-semibold bg-blue-600 text-white px-4 py-2 rounded-xl shadow-md hover:bg-blue-700 transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Add First Account</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {accounts.map((acc) => {
            const Icon = ACCOUNT_TYPE_ICONS[acc.accountType] || Building2;
            const isCreditCard = acc.accountType === AccountType.CREDIT_CARD;

            return (
              <div
                key={acc._id}
                className={`group relative rounded-2xl p-6 transition-all border ${acc.isArchived
                  ? 'bg-slate-50 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800 opacity-75'
                  : 'bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-800 hover:border-slate-700 shadow-xl'
                  }`}
              >
                {/* Accent Color Indicator */}
                <div
                  className="absolute top-0 left-0 right-0 h-1 rounded-t-2xl opacity-80"
                  style={{ backgroundColor: acc.color || '#10B981' }}
                />

                {/* Top Section */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div
                      className="w-10 h-10 rounded-xl flex items-center justify-center shadow-md shrink-0"
                      style={{
                        backgroundColor: `${acc.color || '#10B981'}20`,
                        color: acc.color || '#10B981',
                      }}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <div className="truncate">
                      <h3 className="text-sm font-bold text-white truncate group-hover:text-blue-600 dark:hover:text-blue-400 transition-colors">
                        {acc.name}
                      </h3>
                      <p className="text-xs text-slate-400 truncate">
                        {acc.institutionName || ACCOUNT_TYPE_LABELS[acc.accountType]}
                      </p>
                    </div>
                  </div>

                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md uppercase tracking-wider text-slate-400 bg-slate-800/80 border border-slate-700/60 shrink-0">
                    {acc.accountType.replace('_', ' ')}
                  </span>
                </div>

                {/* Middle Info (Masked number & Balance) */}
                <div className="mt-6 pt-4 border-t border-slate-800/60 space-y-2">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>
                      {acc.accountNumberLast4 ? `•••• ${acc.accountNumberLast4}` : 'Ledger Account'}
                    </span>
                    {acc.isArchived && (
                      <span className="text-[10px] font-bold text-amber-400 bg-amber-950/60 border border-amber-800/60 px-2 py-0.5 rounded-full">
                        Archived
                      </span>
                    )}
                  </div>

                  <div>
                    <span className="text-xs text-slate-400 block">
                      {isCreditCard ? 'Current Liability Owed' : 'Available Balance'}
                    </span>
                    <p
                      className={`text-2xl font-extrabold tracking-tight mt-0.5 ${isCreditCard
                        ? 'text-rose-300'
                        : Number(acc.currentBalance) < 0
                          ? 'text-rose-400'
                          : 'text-white'
                        }`}
                    >
                      {formatCurrency(acc.currentBalance, acc.currency)}
                    </p>
                  </div>

                  {isCreditCard && acc.creditCardSummary && (
                    <div className="pt-2 border-t border-slate-800/50 grid grid-cols-2 gap-2 text-[11px] text-slate-400">
                      {acc.creditCardSummary.creditLimit && (
                        <div>
                          <span>Limit: </span>
                          <span className="text-slate-200 font-mono">
                            {formatCurrency(acc.creditCardSummary.creditLimit, acc.currency)}
                          </span>
                        </div>
                      )}
                      {acc.creditCardSummary.availableCredit && (
                        <div>
                          <span>Available: </span>
                          <span className="text-emerald-400 font-mono">
                            {formatCurrency(acc.creditCardSummary.availableCredit, acc.currency)}
                          </span>
                        </div>
                      )}
                      {acc.creditCardSummary.statementBalance && (
                        <div>
                          <span>Statement: </span>
                          <span className="text-slate-200 font-mono">
                            {formatCurrency(acc.creditCardSummary.statementBalance, acc.currency)}
                          </span>
                        </div>
                      )}
                      {acc.creditCardSummary.paymentDueDayOfMonth && (
                        <div>
                          <span>Due Day: </span>
                          <span className="text-amber-300 font-mono">
                            {acc.creditCardSummary.paymentDueDayOfMonth}th
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Action Controls */}
                <div className="mt-5 pt-3 border-t border-slate-800/60 flex items-center justify-between text-xs text-slate-400">
                  <button
                    onClick={() => handleOpenDetails(acc)}
                    className="flex items-center gap-1.5 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Details & History</span>
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleOpenEdit(acc)}
                      title="Edit Account"
                      className="p-1.5 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                    >
                      <Edit className="w-3.5 h-3.5" />
                    </button>

                    <button
                      onClick={() => handleToggleArchive(acc)}
                      title={acc.isArchived ? 'Restore Account' : 'Archive Account'}
                      className="p-1.5 hover:text-amber-400 hover:bg-amber-500/10 rounded-lg transition-colors cursor-pointer"
                    >
                      <Archive className="w-3.5 h-3.5" />
                    </button>

                    <button
                      onClick={() => {
                        setActiveAccount(acc);
                        setFormError(null);
                        setIsDeleteModalOpen(true);
                      }}
                      title="Delete Account"
                      className="p-1.5 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* CREATE ACCOUNT MODAL */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/35 dark:bg-black/60 backdrop-blur-sm">
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-lg p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between border-b border-slate-800 pb-4">
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <Wallet className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                <span>Create Financial Account</span>
              </h2>
              <button
                onClick={() => setIsCreateModalOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleCreateSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                  Account Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. HDFC Salary Account"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 focus:border-blue-600 rounded-xl px-3.5 py-2 text-sm text-slate-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                    Account Type *
                  </label>
                  <CustomSelect
                    value={formData.accountType}
                    onChange={(e) => setFormData({ ...formData, accountType: e.target.value as AccountType })}
                    className="w-full bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 focus:border-blue-600 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white"
                  >
                    <option value={AccountType.BANK_ACCOUNT}>Bank Account</option>
                    <option value={AccountType.CASH}>Physical Cash</option>
                    <option value={AccountType.DIGITAL_WALLET}>Digital Wallet</option>
                    <option value={AccountType.CREDIT_CARD}>Credit Card</option>
                  </CustomSelect>
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                    Currency *
                  </label>
                  <CustomSelect
                    value={formData.currency}
                    onChange={(e) => setFormData({ ...formData, currency: e.target.value as Currency })}
                    className="w-full bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 focus:border-blue-600 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white"
                  >
                    <option value={Currency.INR}>INR (₹)</option>
                    <option value={Currency.USD}>USD ($)</option>
                    <option value={Currency.EUR}>EUR (€)</option>
                    <option value={Currency.GBP}>GBP (£)</option>
                    <option value={Currency.AED}>AED (د.إ)</option>
                    <option value={Currency.SGD}>SGD (S$)</option>
                  </CustomSelect>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                    Opening Balance
                  </label>
                  <input
                    type="text"
                    placeholder="0.00"
                    value={formData.openingBalance}
                    onChange={(e) => setFormData({ ...formData, openingBalance: e.target.value })}
                    className="w-full bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 focus:border-blue-600 rounded-xl px-3.5 py-2 text-sm text-slate-900 dark:text-white font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                    Last 4 Digits (Optional)
                  </label>
                  <input
                    type="text"
                    maxLength={4}
                    placeholder="e.g. 4321"
                    value={formData.accountNumberLast4}
                    onChange={(e) => setFormData({ ...formData, accountNumberLast4: e.target.value })}
                    className="w-full bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 focus:border-blue-600 rounded-xl px-3.5 py-2 text-sm text-slate-900 dark:text-white font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                  Institution Name
                </label>
                <input
                  type="text"
                  placeholder="e.g. State Bank of India, HDFC, Paytm"
                  value={formData.institutionName}
                  onChange={(e) => setFormData({ ...formData, institutionName: e.target.value })}
                  className="w-full bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 focus:border-blue-600 rounded-xl px-3.5 py-2 text-sm text-slate-900 dark:text-white"
                />
              </div>

              {/* Color Preset Selector */}
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                  Card Theme Color
                </label>
                <div className="flex items-center gap-2">
                  {['#10B981', '#3B82F6', '#8B5CF6', '#EC4899', '#F59E0B', '#06B6D4', '#EF4444'].map((color) => (
                    <button
                      key={color}
                      type="button"
                      onClick={() => setFormData({ ...formData, color })}
                      className={`w-7 h-7 rounded-full border-2 transition-transform cursor-pointer ${formData.color === color ? 'scale-110 border-white' : 'border-transparent'
                        }`}
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-400 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="bg-blue-600 hover:bg-blue-700 text-white font-semibold px-5 py-2 rounded-xl text-xs transition-colors disabled:opacity-50"
                >
                  {isSubmitting ? 'Creating...' : 'Create Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT ACCOUNT MODAL */}
      {isEditModalOpen && activeAccount && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/35 dark:bg-black/60 backdrop-blur-sm">
                <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-t-2xl sm:rounded-2xl w-full max-w-lg max-h-[92dvh] overflow-y-auto p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] sm:pb-6 shadow-2xl space-y-5">
                  <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
                    <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <Edit className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                      <span>Edit Account Details</span>
                    </h2>
                    <button
                      type="button"
                      onClick={() => setIsEditModalOpen(false)}
                      className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>

                  {formError && (
                      <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 dark:bg-rose-500/10 dark:border-rose-500/20 dark:text-rose-300 text-xs flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>{formError}</span>
                      </div>
            )}

                      <form onSubmit={handleEditSubmit} className="space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5">
                              Account Name *
                            </label>
                            <input
                              type="text"
                              required
                              value={formData.name}
                              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                              className="w-full bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 focus:border-blue-600 rounded-xl px-3.5 py-2 text-sm text-slate-900 dark:text-white"
                            />
                          </div>

                            <div>
                              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5">
                                Account Type *
                              </label>
                              <CustomSelect
                                value={formData.accountType}
                                onChange={(e) =>
                                  setFormData({ ...formData, accountType: e.target.value as AccountType })
                                }
                                className="w-full bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 focus:border-blue-600 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white"
                              >
                                <option value={AccountType.BANK_ACCOUNT}>Bank Account</option>
                                <option value={AccountType.CASH}>Physical Cash</option>
                                <option value={AccountType.DIGITAL_WALLET}>Digital Wallet</option>
                                <option value={AccountType.CREDIT_CARD}>Credit Card</option>
                              </CustomSelect>
                            </div>
                          </div>

                            {(activeAccount.accountType === AccountType.CREDIT_CARD) !==
                              (formData.accountType === AccountType.CREDIT_CARD) &&
                              Number(activeAccount.currentBalance || 0) !== 0 && (
                                <div className="p-3.5 rounded-xl bg-blue-50 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/30 space-y-2 text-xs">
                                  <p className="font-semibold text-blue-800 dark:text-blue-300">
                                    Balance Sign Reconciliation
                                  </p>
                                  <p className="text-blue-700 dark:text-blue-200 leading-relaxed">
                                    {formData.accountType === AccountType.CREDIT_CARD ? (
                                      <>
                                        Switching from an asset account to <strong>Credit Card</strong> will convert{' '}
                                        <span className="font-mono font-semibold">
                                          {formatCurrency(activeAccount.currentBalance, activeAccount.currency)}
                                        </span>{' '}
                                        into{' '}
                                        <span className="font-mono font-semibold">
                                          {formatCurrency(
                                            String(-Number(activeAccount.currentBalance)),
                                            activeAccount.currency
                                          )}
                                        </span>{' '}
                                        credit card liability.
                                      </>
                                    ) : (
                                      <>
                                        Switching from <strong>Credit Card</strong> to an asset account will convert{' '}
                                        <span className="font-mono font-semibold">
                                          {formatCurrency(activeAccount.currentBalance, activeAccount.currency)}
                                        </span>{' '}
                                        liability into{' '}
                                        <span className="font-mono font-semibold">
                                          {formatCurrency(
                                            String(-Number(activeAccount.currentBalance)),
                                            activeAccount.currency
                                          )}
                                        </span>{' '}
                                        asset balance.
                                      </>
                                    )}
                                  </p>
                                  <label className="inline-flex items-center gap-2 text-blue-800 dark:text-blue-200 font-medium cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={invertBalanceSign}
                                      onChange={(e) => setInvertBalanceSign(e.target.checked)}
                                      className="rounded border-blue-300 dark:border-blue-700 text-blue-600 focus:ring-blue-500/30"
                                    />
                                    <span>Invert opening balance sign when converting</span>
                                  </label>
                                </div>
                              )}

                            {formData.accountType === AccountType.CREDIT_CARD && (
                              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-3">
                                <p className="text-[11px] font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                                  Credit Card Settings
                                </p>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                  <div>
                                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                      Credit Limit
                                    </label>
                                    <input
                                      type="number"
                                      step="0.01"
                                      min="0"
                                      placeholder="e.g. 150000"
                                      value={editCreditLimit}
                                      onChange={(e) => setEditCreditLimit(e.target.value)}
                                      className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 focus:border-blue-600 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white font-mono"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                      Statement Day
                                    </label>
                                    <input
                                      type="number"
                                      min={1}
                                      max={31}
                                      placeholder="1-31"
                                      value={editStatementDay}
                                      onChange={(e) => setEditStatementDay(e.target.value)}
                                      className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 focus:border-blue-600 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white font-mono"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                                      Payment Due Day
                                    </label>
                                    <input
                                      type="number"
                                      min={1}
                                      max={31}
                                      placeholder="1-31"
                                      value={editPaymentDueDay}
                                      onChange={(e) => setEditPaymentDueDay(e.target.value)}
                                      className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 focus:border-blue-600 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white font-mono"
                                    />
                                  </div>
                                </div>
                              </div>
                            )}

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div>
                                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5">
                                  Institution Name
                                </label>
                                <input
                                  type="text"
                                  value={formData.institutionName}
                                  onChange={(e) => setFormData({ ...formData, institutionName: e.target.value })}
                                  className="w-full bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 focus:border-blue-600 rounded-xl px-3.5 py-2 text-sm text-slate-900 dark:text-white"
                                />
                              </div>

                              <div>
                                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5">
                                  Last 4 Digits
                                </label>
                                <input
                                  type="text"
                                  maxLength={4}
                                  value={formData.accountNumberLast4}
                                  onChange={(e) => setFormData({ ...formData, accountNumberLast4: e.target.value })}
                                  className="w-full bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 focus:border-blue-600 rounded-xl px-3.5 py-2 text-sm text-slate-900 dark:text-white font-mono"
                                />
                              </div>
                            </div>

                            <div>
                                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5">
                                  Description
                                </label>
                                <textarea
                                  rows={2}
                                  value={formData.description}
                                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                                  className="w-full bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 focus:border-blue-600 rounded-xl px-3.5 py-2 text-sm text-slate-900 dark:text-white"
                                />
                            </div>

                            <div>
                                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5">
                                  Card Theme Color
                                </label>
                                <div className="flex items-center gap-2">
                                  {['#10B981', '#3B82F6', '#8B5CF6', '#EC4899', '#F59E0B', '#06B6D4', '#EF4444'].map((color) => (
                                    <button
                                      key={color}
                                      type="button"
                                      onClick={() => setFormData({ ...formData, color })}
                      className={`w-7 h-7 rounded-full border-2 transition-transform cursor-pointer ${formData.color === color ? 'scale-110 border-slate-900 dark:border-white' : 'border-transparent'
                                        }`}
                                      style={{ backgroundColor: color }}
                                    />
                                  ))}
                                </div>
                            </div>

                              <div className="flex justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
                                <button
                                  type="button"
                                  onClick={() => setIsEditModalOpen(false)}
                                  className="min-h-[40px] px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="submit"
                                  disabled={isSubmitting}
                                  className="min-h-[40px] bg-blue-600 hover:bg-blue-700 text-white font-semibold px-5 py-2 rounded-xl text-xs transition-colors disabled:opacity-50 cursor-pointer"
                                >
                                  {isSubmitting ? 'Saving...' : 'Save Changes'}
                                </button>
                              </div>
                            </form>
                          </div>
                        </div>
      )}

                        {/* ACCOUNT DETAILS & HISTORY MODAL */}
                        {isDetailsModalOpen && activeAccount && (
                          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/35 dark:bg-black/60 backdrop-blur-sm">
                            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-2xl p-6 shadow-2xl space-y-6">
                              <div className="flex items-start justify-between border-b border-slate-800 pb-4">
                                <div>
                                  <h2 className="text-xl font-bold text-white flex items-center gap-2">
                                    <span>{activeAccount.name}</span>
                                    {activeAccount.isArchived && (
                                      <span className="text-xs text-amber-400 bg-amber-950/80 border border-amber-800/80 px-2 py-0.5 rounded-full">
                                        Archived
                                      </span>
                                    )}
                                  </h2>
                                  <p className="text-xs text-slate-400 mt-0.5">
                                    {activeAccount.institutionName || ACCOUNT_TYPE_LABELS[activeAccount.accountType]} • {activeAccount.currency}
                                  </p>
                                </div>
                                <button
                                  onClick={() => setIsDetailsModalOpen(false)}
                                  className="text-slate-400 hover:text-white"
                                >
                                  <X className="w-5 h-5" />
                                </button>
                              </div>

                              {/* Balances Grid */}
                              <div className="grid grid-cols-2 gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800">
                                <div>
                                  <span className="text-xs text-slate-400 font-semibold uppercase tracking-wider">
                                    Reconciled Current Balance
                                  </span>
                                  <p className="text-2xl font-bold text-emerald-400 mt-1 font-mono">
                                    {formatCurrency(activeAccount.currentBalance, activeAccount.currency)}
                                  </p>
                                </div>
                                <div>
                                  <span className="text-xs text-slate-400 font-semibold uppercase tracking-wider">
                                    Ledger Opening Balance
                                  </span>
                                  <p className="text-2xl font-bold text-slate-300 mt-1 font-mono">
                                    {formatCurrency(activeAccount.openingBalance, activeAccount.currency)}
                                  </p>
                                </div>
                              </div>

                              {/* Transactions History Preview */}
                              <div className="space-y-3">
                                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                                  Recent Ledger Activity
                                </h3>
                                {accountHistory.length === 0 ? (
                                  <div className="p-8 text-center rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                                    No recorded transactions yet for this account.
                                  </div>
                                ) : (
                                  <div className="space-y-2 max-h-56 overflow-y-auto">
                                    {accountHistory.map((tx: RecentTxItem) => (
                                      <div
                                        key={tx._id}
                                        className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 text-xs"
                                      >
                                        <div>
                                          <p className="font-semibold text-white">{tx.description}</p>
                                          <p className="text-[10px] text-slate-400">
                                            {new Date(tx.transactionDate).toLocaleDateString()} • {tx.type}
                                          </p>
                                        </div>
                                        <span className="font-mono font-bold text-slate-200">
                                          {tx.amount?.toString()}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>

                              <div className="flex justify-end pt-4 border-t border-slate-800">
                                <button
                                  onClick={() => setIsDetailsModalOpen(false)}
                                  className="bg-slate-800 hover:bg-slate-700 text-white font-semibold px-4 py-2 rounded-xl text-xs"
                                >
                                  Close
                                </button>
                              </div>
                            </div>
                          </div>
                        )}

                        {/* DELETE CONFIRMATION MODAL */}
                        {isDeleteModalOpen && activeAccount && (
                          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/35 dark:bg-black/60 backdrop-blur-sm">
                            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-4">
                              <div className="flex items-center gap-3 text-rose-400">
                                <div className="p-2 rounded-xl bg-rose-500/10 border border-rose-500/20">
                                  <Trash2 className="w-5 h-5" />
                                </div>
                                <h3 className="text-base font-bold text-white">Delete Account</h3>
                              </div>

                              <p className="text-xs text-slate-300 leading-relaxed">
                                Are you sure you want to permanently delete <strong className="text-white">{activeAccount.name}</strong>?
                              </p>
                              <p className="text-[11px] text-slate-400 bg-slate-50 dark:bg-slate-950/70 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                                WealthOS financial integrity protects audit history: if this account has any historical transactions recorded, deletion will be rejected. You should archive it instead.
                              </p>

                              {formError && (
                                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs flex items-center gap-2">
                                  <AlertCircle className="w-4 h-4 shrink-0" />
                                  <span>{formError}</span>
                                </div>
                              )}

                              <div className="flex justify-end gap-3 pt-3">
                                <button
                                  type="button"
                                  onClick={() => setIsDeleteModalOpen(false)}
                                  className="px-4 py-2 text-xs font-semibold text-slate-400 hover:text-white"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={isSubmitting}
                                  onClick={handleDeleteAccount}
                                  className="bg-rose-500 hover:bg-rose-600 text-white font-semibold px-4 py-2 rounded-xl text-xs transition-colors disabled:opacity-50"
                                >
                                  {isSubmitting ? 'Deleting...' : 'Confirm Delete'}
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                    </div>
                  );
}

'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Receipt,
  Plus,
  ArrowRightLeft,
  ArrowUpRight,
  ArrowDownLeft,
  Search,
  Trash2,
  Edit2,
  Eye,
  AlertCircle,
  X,
  Split,
  Landmark,
  Tag,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
} from 'lucide-react';
import { AccountType, TransactionStatus, TransactionType } from '@/types/enums';
import { CustomSelect } from '@/components/ui/CustomSelect';

interface AccountOption {
  _id: string;
  name: string;
  accountType: AccountType;
  currency: string;
  color?: string;
  icon?: string;
  currentBalance?: string;
}

interface CategoryOption {
  _id: string;
  name: string;
  type: string;
  color?: string;
  icon?: string;
  parentId?: string | null;
}

interface SplitItemData {
  categoryId: string;
  amount: string;
  description?: string;
}

interface TransactionItem {
  _id: string;
  accountId: {
    _id: string;
    name: string;
    accountType: AccountType;
    color?: string;
    icon?: string;
  };
  categoryId?: {
    _id: string;
    name: string;
    type: string;
    color?: string;
    icon?: string;
  } | null;
  type: TransactionType;
  amount: string;
  currency: string;
  description: string;
  transactionDate: string;
  status: TransactionStatus;
  payee?: string;
  notes?: string;
  tags?: string[];
  splits?: Array<{
    categoryId: {
      _id: string;
      name: string;
      color?: string;
      icon?: string;
    };
    amount: string;
    description?: string;
  }>;
  transferGroupId?: {
    _id: string;
    sourceAccountId: string;
    destinationAccountId: string;
  } | null;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

interface SummaryStats {
  totalIncome: string;
  totalExpenses: string;
  netCashFlow: string;
  totalCount: number;
}

export default function TransactionsPage() {
  // Data States
  const [transactions, setTransactions] = useState<TransactionItem[]>([]);
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [summary, setSummary] = useState<SummaryStats>({
    totalIncome: '0.00',
    totalExpenses: '0.00',
    netCashFlow: '0.00',
    totalCount: 0,
  });

  // Filter & Pagination States
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedType, setSelectedType] = useState<string>('ALL');
  const [selectedAccount, setSelectedAccount] = useState<string>('ALL');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [page, setPage] = useState(1);
  const [limit] = useState(15);
  const [totalPages, setTotalPages] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Modals
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [activeTransaction, setActiveTransaction] = useState<TransactionItem | null>(null);

  // Form States - Standard Transaction
  const [formType, setFormType] = useState<TransactionType>(TransactionType.EXPENSE);
  const [formAccountId, setFormAccountId] = useState('');
  const [formCategoryId, setFormCategoryId] = useState('');
  const [formAmount, setFormAmount] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formDate, setFormDate] = useState('');
  const [formPayee, setFormPayee] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [isSplitMode, setIsSplitMode] = useState(false);
  const [formSplits, setFormSplits] = useState<SplitItemData[]>([]);

  // Form States - Transfer
  const [transferSourceId, setTransferSourceId] = useState('');
  const [transferDestId, setTransferDestId] = useState('');
  const [transferAmount, setTransferAmount] = useState('');
  const [transferDate, setTransferDate] = useState('');
  const [transferDesc, setTransferDesc] = useState('');

  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Debounce search input
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 350);
    return () => clearTimeout(handler);
  }, [search]);

  // Fetch Accounts & Categories on Mount
  useEffect(() => {
    let active = true;
    async function loadMeta() {
      try {
        const [accRes, catRes] = await Promise.all([
          fetch('/api/v1/accounts'),
          fetch('/api/v1/categories'),
        ]);

        const [accData, catData] = await Promise.all([accRes.json(), catRes.json()]);

        if (active && accData.success && accData.data?.accounts) {
          setAccounts(accData.data.accounts);
          if (accData.data.accounts.length > 0) {
            setFormAccountId(accData.data.accounts[0]._id);
            setTransferSourceId(accData.data.accounts[0]._id);
            if (accData.data.accounts.length > 1) {
              setTransferDestId(accData.data.accounts[1]._id);
            }
          }
        }

        if (active && catData.success && catData.data?.categories) {
          setCategories(catData.data.categories);
        }
      } catch {
        // Silently handle meta fetch error; fallback UI handles empty options
      }
    }
    loadMeta();
    return () => {
      active = false;
    };
  }, []);

  // Fetch Transactions List
  const fetchTransactions = useCallback(async () => {
    try {
      setIsLoading(true);
      setErrorMessage(null);

      const params = new URLSearchParams();
      params.set('page', page.toString());
      params.set('limit', limit.toString());

      if (selectedType !== 'ALL') params.set('type', selectedType);
      if (selectedAccount !== 'ALL') params.set('accountId', selectedAccount);
      if (selectedCategory !== 'ALL') params.set('categoryId', selectedCategory);
      if (debouncedSearch.trim()) params.set('search', debouncedSearch.trim());

      const res = await fetch(`/api/v1/transactions?${params.toString()}`);
      const data = await res.json();

      if (data.success && data.data) {
        setTransactions(data.data.transactions);
        setSummary(data.data.summary);
        setTotalPages(data.data.pagination.totalPages || 1);
      } else {
        setErrorMessage(data?.error?.message || 'Failed to load transactions');
      }
    } catch {
      setErrorMessage('Network error while connecting to WealthOS API.');
    } finally {
      setIsLoading(false);
    }
  }, [page, limit, selectedType, selectedAccount, selectedCategory, debouncedSearch]);

  useEffect(() => {
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchTransactions().then(() => {
      if (!active) return;
    });
    return () => {
      active = false;
    };
  }, [fetchTransactions]);

  // Safely extract decimal string from serialized string, number, or MongoDB $numberDecimal object
  const extractDecimalString = (val: unknown): string => {
    if (val === null || val === undefined) return '0';
    if (typeof val === 'string') return val;
    if (typeof val === 'number') return Number.isFinite(val) ? String(val) : '0';
    if (typeof val === 'object') {
      const obj = val as { $numberDecimal?: unknown };
      if (typeof obj.$numberDecimal === 'string') return obj.$numberDecimal;
    }
    return '0';
  };

  // Format INR Currency
    const formatINR = (val: unknown) => {
      const num = Number(extractDecimalString(val)) || 0;
      return new Intl.NumberFormat('en-IN', {
        style: 'currency',
        currency: 'INR',
        maximumFractionDigits: 2,
      }).format(num);
    };

    // Split calculation helper
    const calculateAllocatedSplits = () => {
      return formSplits.reduce((acc, curr) => acc + (parseFloat(curr.amount) || 0), 0);
    };

    const getSplitRemaining = () => {
      const total = parseFloat(formAmount) || 0;
      const allocated = calculateAllocatedSplits();
      return Math.round((total - allocated) * 100) / 100;
    };

    // Open Create Modal
    const handleOpenCreate = () => {
      setFormType(TransactionType.EXPENSE);
      if (accounts.length > 0 && !formAccountId) {
        setFormAccountId(accounts[0]._id);
      }
      setFormCategoryId('');
      setFormAmount('');
      setFormDescription('');
      setFormDate(new Date().toISOString().slice(0, 10));
      setFormPayee('');
      setFormNotes('');
      setIsSplitMode(false);
      setFormSplits([]);
      setFormError(null);
      setIsCreateModalOpen(true);
    };

    // Open Transfer Modal
    const handleOpenTransfer = () => {
      if (accounts.length >= 2) {
        setTransferSourceId(accounts[0]._id);
        setTransferDestId(accounts[1]._id);
      }
      setTransferAmount('');
      setTransferDate(new Date().toISOString().slice(0, 10));
      setTransferDesc('');
      setFormError(null);
      setIsTransferModalOpen(true);
    };

    // Open Details Modal
    const handleOpenDetails = (tx: TransactionItem) => {
      setActiveTransaction(tx);
      setIsDetailsModalOpen(true);
    };

    // Open Edit Modal
    const handleOpenEdit = (tx: TransactionItem) => {
      setActiveTransaction(tx);
      setFormAmount(extractDecimalString(tx.amount));
      setFormDescription(tx.description);
      setFormDate(tx.transactionDate ? new Date(tx.transactionDate).toISOString().slice(0, 10) : '');
      setFormPayee(tx.payee || '');
      setFormNotes(tx.notes || '');
      setFormCategoryId(tx.categoryId?._id || '');

      if (tx.splits && tx.splits.length > 0) {
        setIsSplitMode(true);
        setFormSplits(
          tx.splits.map((s) => ({
            categoryId: s.categoryId._id,
            amount: extractDecimalString(s.amount),
            description: s.description || '',
          }))
        );
      } else {
        setIsSplitMode(false);
        setFormSplits([]);
      }

      setFormError(null);
      setIsEditModalOpen(true);
    };

    // Open Delete Modal
    const handleOpenDelete = (tx: TransactionItem) => {
      setActiveTransaction(tx);
      setIsDeleteModalOpen(true);
    };

    // Add Split Row
    const handleAddSplitRow = () => {
      const firstCat = categories.find((c) => c.type === (formType === TransactionType.INCOME ? 'INCOME' : 'EXPENSE'))?._id || categories[0]?._id || '';
      setFormSplits([...formSplits, { categoryId: firstCat, amount: '', description: '' }]);
    };

    // Remove Split Row
    const handleRemoveSplitRow = (index: number) => {
      setFormSplits(formSplits.filter((_, i) => i !== index));
    };

    // Update Split Row
    const handleUpdateSplitRow = (index: number, field: keyof SplitItemData, value: string) => {
      const updated = [...formSplits];
      updated[index] = { ...updated[index], [field]: value };
      setFormSplits(updated);
    };

    // Submit Create Transaction
    const handleSubmitCreate = async (e: React.FormEvent) => {
      e.preventDefault();
      setFormError(null);

      const parsedAmount = parseFloat(formAmount);
      if (isNaN(parsedAmount) || parsedAmount <= 0) {
        setFormError('Please enter a valid amount greater than 0');
        return;
      }

      if (!formDescription.trim()) {
        setFormError('Transaction description is required');
        return;
      }

      if (!formAccountId) {
        setFormError('Please select an account');
        return;
      }

      if (isSplitMode) {
        if (formSplits.length < 2) {
          setFormError('A split transaction requires at least 2 split category items');
          return;
        }
        const remaining = getSplitRemaining();
        if (Math.abs(remaining) > 0.001) {
          setFormError(`Split amounts do not balance with total amount. Remaining: ₹${remaining.toFixed(2)}`);
          return;
        }
      }

      try {
        setIsSubmitting(true);
        const payload: Record<string, unknown> = {
          accountId: formAccountId,
          type: formType,
          amount: parsedAmount.toFixed(2),
          description: formDescription.trim(),
          transactionDate: formDate,
          payee: formPayee.trim() || undefined,
          notes: formNotes.trim() || undefined,
        };

        if (isSplitMode) {
          payload.splits = formSplits.map((s) => ({
            categoryId: s.categoryId,
            amount: parseFloat(s.amount).toFixed(2),
            description: s.description?.trim() || undefined,
          }));
        } else if (formCategoryId) {
          payload.categoryId = formCategoryId;
        }

        const res = await fetch('/api/v1/transactions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        const data = await res.json();
        if (!res.ok || !data.success) {
          setFormError(data?.error?.message || 'Failed to record transaction');
          return;
        }

        setIsCreateModalOpen(false);
        fetchTransactions();
      } catch {
        setFormError('Network error while recording transaction');
      } finally {
        setIsSubmitting(false);
      }
    };

    // Submit Transfer
    const handleSubmitTransfer = async (e: React.FormEvent) => {
      e.preventDefault();
      setFormError(null);

      if (transferSourceId === transferDestId) {
        setFormError('Source and destination accounts must be different');
        return;
      }

      const parsedAmount = parseFloat(transferAmount);
      if (isNaN(parsedAmount) || parsedAmount <= 0) {
        setFormError('Please enter a valid transfer amount greater than 0');
        return;
      }

      if (!transferDesc.trim()) {
        setFormError('Transfer description is required');
        return;
      }

      try {
        setIsSubmitting(true);
        const res = await fetch('/api/v1/transfers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sourceAccountId: transferSourceId,
            destinationAccountId: transferDestId,
            amount: parsedAmount.toFixed(2),
            transactionDate: transferDate,
            description: transferDesc.trim(),
          }),
        });

        const data = await res.json();
        if (!res.ok || !data.success) {
          setFormError(data?.error?.message || 'Failed to complete transfer');
          return;
        }

        setIsTransferModalOpen(false);
        fetchTransactions();
      } catch {
        setFormError('Network error while processing transfer');
      } finally {
        setIsSubmitting(false);
      }
    };

    // Submit Edit
    const handleSubmitEdit = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!activeTransaction) return;
      setFormError(null);

      const parsedAmount = parseFloat(formAmount);
      if (isNaN(parsedAmount) || parsedAmount <= 0) {
        setFormError('Please enter a valid amount greater than 0');
        return;
      }

      if (!formDescription.trim()) {
        setFormError('Transaction description is required');
        return;
      }

      if (isSplitMode) {
        if (formSplits.length < 2) {
          setFormError('A split transaction requires at least 2 split category items');
          return;
        }
        const remaining = getSplitRemaining();
        if (Math.abs(remaining) > 0.001) {
          setFormError(`Split amounts do not balance with total amount. Remaining: ₹${remaining.toFixed(2)}`);
          return;
        }
      }

      try {
        setIsSubmitting(true);
        const payload: Record<string, unknown> = {
          amount: parsedAmount.toFixed(2),
          description: formDescription.trim(),
          transactionDate: formDate,
          payee: formPayee.trim() || undefined,
          notes: formNotes.trim() || undefined,
        };

        if (isSplitMode) {
          payload.splits = formSplits.map((s) => ({
            categoryId: s.categoryId,
            amount: parseFloat(s.amount).toFixed(2),
            description: s.description?.trim() || undefined,
          }));
          payload.categoryId = null;
        } else {
          payload.splits = [];
          payload.categoryId = formCategoryId || null;
        }

        const res = await fetch(`/api/v1/transactions/${activeTransaction._id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        const data = await res.json();
        if (!res.ok || !data.success) {
          setFormError(data?.error?.message || 'Failed to update transaction');
          return;
        }

        setIsEditModalOpen(false);
        fetchTransactions();
      } catch {
        setFormError('Network error while updating transaction');
      } finally {
        setIsSubmitting(false);
      }
    };

    // Submit Delete
    const handleSubmitDelete = async () => {
      if (!activeTransaction) return;

      try {
        setIsSubmitting(true);
        const res = await fetch(`/api/v1/transactions/${activeTransaction._id}`, {
          method: 'DELETE',
        });

        const data = await res.json();
        if (!res.ok || !data.success) {
          alert(data?.error?.message || 'Failed to delete transaction');
          return;
        }

        setIsDeleteModalOpen(false);
        fetchTransactions();
      } catch {
        alert('Network error while deleting transaction');
      } finally {
        setIsSubmitting(false);
      }
    };

    // Visual helper for transaction icon & badge
    const renderTypeIcon = (type: TransactionType) => {
      switch (type) {
        case TransactionType.INCOME:
          return <ArrowDownLeft className="w-4 h-4 text-emerald-400" />;
        case TransactionType.EXPENSE:
          return <ArrowUpRight className="w-4 h-4 text-rose-400" />;
        case TransactionType.TRANSFER:
          return <ArrowRightLeft className="w-4 h-4 text-sky-400" />;
        case TransactionType.REFUND:
          return <RefreshCw className="w-4 h-4 text-emerald-400" />;
        case TransactionType.ADJUSTMENT:
          return <Receipt className="w-4 h-4 text-amber-400" />;
      }
    };

    return (
      <div className="px-3.5 py-4 sm:p-6 lg:p-8 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:pb-8 max-w-7xl mx-auto w-full min-w-0 space-y-5 sm:space-y-8">
        {/* Page Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3.5 border-b border-slate-200 dark:border-slate-800 pb-5 sm:pb-6">
          <div className="space-y-1">
            <h1 className="text-lg sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
              <Receipt className="w-5 h-5 sm:w-6 sm:h-6 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>Financial Ledger & Transactions</span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
              Real-time auditable ledger tracking income, expenses, atomic transfers, and split categories.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2.5">
            <button
              onClick={handleOpenTransfer}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 text-xs sm:text-sm font-medium bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-xl transition-colors cursor-pointer shadow-xs"
            >
              <ArrowRightLeft className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>Transfer</span>
            </button>
            <button
              onClick={handleOpenCreate}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 text-xs sm:text-sm font-semibold bg-blue-600 hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500 text-white rounded-xl transition-colors cursor-pointer shadow-xs"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>New Entry</span>
            </button>
          </div>
        </div>

        {/* Financial Summary Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5">
          <div className="bg-white dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-medium">
              <span>Inflow / Income</span>
              <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                <ArrowDownLeft className="w-4 h-4" />
              </div>
            </div>
            <div className={`mt-3 text-2xl font-bold tracking-tight ${parseFloat(summary.totalIncome) > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'}`}>
              {formatINR(summary.totalIncome)}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">Based on current filter view</div>
          </div>

          <div className="bg-white dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-medium">
              <span>Outflow / Expenses</span>
              <div className="p-2 rounded-xl bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400">
                <ArrowUpRight className="w-4 h-4" />
              </div>
            </div>
            <div className={`mt-3 text-2xl font-bold tracking-tight ${parseFloat(summary.totalExpenses) > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500 dark:text-slate-400'}`}>
              {formatINR(summary.totalExpenses)}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">Includes card and debit expenses</div>
          </div>

          <div className="bg-white dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-medium">
              <span>Net Cash Flow</span>
              <div className="p-2 rounded-xl bg-blue-50 dark:bg-blue-500/10 text-blue-600 dark:text-blue-400">
                <Receipt className="w-4 h-4" />
              </div>
            </div>
            <div
              className={`mt-3 text-2xl font-bold tracking-tight ${parseFloat(summary.netCashFlow) > 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : parseFloat(summary.netCashFlow) < 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-slate-500 dark:text-slate-400'
                }`}
            >
              {formatINR(Math.abs(parseFloat(summary.netCashFlow)))}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
              {parseFloat(summary.netCashFlow) > 0 ? 'Net surplus' : parseFloat(summary.netCashFlow) < 0 ? 'Net deficit' : 'Unchanged'}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
              {parseFloat(summary.netCashFlow) > 0 ? 'Net surplus' : parseFloat(summary.netCashFlow) < 0 ? 'Net deficit' : 'Unchanged'}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
            <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-medium">
              <span>Filtered Records</span>
              <div className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-blue-600 dark:text-blue-400">
                <Tag className="w-4 h-4" />
              </div>
            </div>
            <div className="mt-3 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              {summary.totalCount} entries
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">Page {page} of {totalPages}</div>
          </div>
        </div>

        {/* Filter & Search Bar */}
        <div className="bg-white dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 shadow-xs">
          <div className="flex flex-col lg:flex-row gap-3">
            {/* Search Box */}
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Search description or payee..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full h-10 pl-10 pr-4 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-slate-200 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600 transition-colors"
              />
            </div>

            {/* Account Filter */}
            <div className="w-full sm:w-52">
              <CustomSelect
                aria-label="Filter by account"
                value={selectedAccount}
                onChange={(e) => {
                  setSelectedAccount(e.target.value);
                  setPage(1);
                }}
                className="w-full h-10 px-3 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-slate-200 focus:outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600 transition-colors"
              >
                <option value="ALL">All Accounts</option>
                {accounts.map((acc) => (
                  <option key={acc._id} value={acc._id}>
                    {acc.name}
                  </option>
                ))}
              </CustomSelect>
            </div>

            {/* Category Filter */}
            <div className="w-full sm:w-52">
              <CustomSelect
                aria-label="Filter by category"
                value={selectedCategory}
                onChange={(e) => {
                  setSelectedCategory(e.target.value);
                  setPage(1);
                }}
                className="w-full h-10 px-3 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl text-sm text-slate-900 dark:text-slate-200 focus:outline-none focus:border-blue-600 focus:ring-1 focus:ring-blue-600 transition-colors"
              >
                <option value="ALL">All Categories</option>
                {categories.map((cat) => (
                  <option key={cat._id} value={cat._id}>
                    {cat.name} ({cat.type})
                  </option>
                ))}
              </CustomSelect>
            </div>
          </div>

          {/* Type Filter Pills */}
          <div className="flex items-center gap-2 overflow-x-auto pb-0.5 text-xs">
            {['ALL', 'INCOME', 'EXPENSE', 'TRANSFER', 'REFUND', 'ADJUSTMENT'].map((t) => (
              <button
                key={t}
                onClick={() => {
                  setSelectedType(t);
                  setPage(1);
                }}
                className={`px-3.5 py-1.5 rounded-lg font-medium transition-colors whitespace-nowrap cursor-pointer ${selectedType === t
                  ? 'bg-blue-600 text-white font-semibold shadow-xs'
                  : 'bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                  }`}
              >
                {t === 'ALL' ? 'All Types' : t.charAt(0) + t.slice(1).toLowerCase()}
              </button>
            ))}
          </div>
        </div>

        {/* Error Message */}
        {errorMessage && (
          <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/20 text-rose-700 dark:text-rose-400 flex items-center gap-3 text-sm">
            <AlertCircle className="w-5 h-5 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Transactions Data Table (Desktop) & Cards (Mobile) */}
        <div className="bg-white dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
          {isLoading ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="h-14 bg-slate-100 dark:bg-slate-800/40 rounded-xl animate-pulse" />
              ))}
            </div>
          ) : transactions.length === 0 ? (
            <div className="py-10 px-6 text-center space-y-3">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-blue-50 dark:bg-slate-800 flex items-center justify-center text-blue-600 dark:text-blue-400">
                <Receipt className="w-6 h-6" />
              </div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-200">No transactions found</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 max-w-sm mx-auto">
                No ledger records match the selected filters. Record a new transaction or reset filters.
              </p>
              <button
                onClick={handleOpenCreate}
                className="mt-2 inline-flex items-center gap-2 h-10 px-4 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs rounded-xl transition-colors cursor-pointer shadow-xs"
              >
                <Plus className="w-4 h-4" />
                Record First Transaction
              </button>
            </div>
          ) : (
            <div>
              {/* Desktop Table View */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-sm text-slate-300">
                  <thead className="bg-slate-50 dark:bg-slate-950/70 text-xs text-slate-400 uppercase tracking-wider border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-3 px-4">Date</th>
                      <th className="py-3 px-4">Description / Payee</th>
                      <th className="py-3 px-4">Account</th>
                      <th className="py-3 px-4">Category</th>
                      <th className="py-3 px-4 text-right">Amount</th>
                      <th className="py-3 px-4 text-center">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {transactions.map((tx) => {
                      const isIncome = tx.type === TransactionType.INCOME || tx.type === TransactionType.REFUND;
                      const isTransferIn = tx.type === TransactionType.TRANSFER && tx.metadata?.isOutflow === false;
                      const isTransferOut = tx.type === TransactionType.TRANSFER && tx.metadata?.isOutflow === true;

                      return (
                        <tr key={tx._id} className="hover:bg-slate-800/30 transition-colors">
                          {/* Date */}
                          <td className="py-3.5 px-4 whitespace-nowrap text-xs text-slate-400">
                            {new Date(tx.transactionDate).toLocaleDateString('en-IN', {
                              year: 'numeric',
                              month: 'short',
                              day: 'numeric',
                            })}
                          </td>

                          {/* Description & Payee */}
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-2">
                              <div className="p-1 rounded-md bg-slate-800 shrink-0">
                                {renderTypeIcon(tx.type)}
                              </div>
                              <div className="min-w-0">
                                <div className="font-medium text-slate-100 truncate max-w-xs">
                                  {tx.description}
                                </div>
                                {tx.payee && (
                                  <div className="text-xs text-slate-400 truncate">
                                    Payee: {tx.payee}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>

                          {/* Account */}
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <span
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium"
                              style={{
                                backgroundColor: `${tx.accountId?.color || '#3b82f6'}15`,
                                color: tx.accountId?.color || '#60a5fa',
                              }}
                            >
                              <Landmark className="w-3.5 h-3.5" />
                              {tx.accountId?.name || 'Account'}
                            </span>
                          </td>

                          {/* Category */}
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            {tx.splits && tx.splits.length > 0 ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-purple-500/10 text-purple-400 border border-purple-500/20">
                                <Split className="w-3 h-3" />
                                Split ({tx.splits.length})
                              </span>
                            ) : tx.categoryId ? (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-800 text-slate-300">
                                <Tag className="w-3 h-3 text-emerald-400" />
                                <Tag className="w-3 h-3 text-blue-600 dark:text-blue-400" />
                                {tx.categoryId.name}
                              </span>
                            ) : (
                              <span className="text-xs text-slate-500 italic">Uncategorized</span>
                            )}
                          </td>

                          {/* Amount */}
                          <td className="py-3.5 px-4 whitespace-nowrap text-right font-semibold">
                            <span
                              className={
                                isIncome || isTransferIn
                                  ? 'text-emerald-400'
                                  : isTransferOut
                                    ? 'text-sky-400'
                                    : 'text-rose-400'
                              }
                            >
                              {isIncome || isTransferIn ? '+' : '-'}
                              {formatINR(tx.amount)}
                            </span>
                          </td>

                          {/* Actions */}
                          <td className="py-3.5 px-4 whitespace-nowrap text-center">
                            <div className="flex items-center justify-center gap-1">
                              <button
                                onClick={() => handleOpenDetails(tx)}
                                className="p-1.5 text-slate-400 hover:text-slate-100 hover:bg-slate-800 rounded transition-colors cursor-pointer"
                                title="View Details"
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                              <button
                                onClick={() => handleOpenEdit(tx)}
                                className="p-1.5 text-slate-400 hover:text-slate-100 hover:bg-slate-800 rounded transition-colors cursor-pointer"
                                title="Edit Transaction"
                              >
                                <Edit2 className="w-4 h-4" />
                              </button>
                              <button
                                onClick={() => handleOpenDelete(tx)}
                                className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-slate-800 rounded transition-colors cursor-pointer"
                                title="Delete Transaction"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card List View */}
              <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800/80">
                {transactions.map((tx) => {
                  const isIncome = tx.type === TransactionType.INCOME || tx.type === TransactionType.REFUND;
                  const isTransferIn = tx.type === TransactionType.TRANSFER && tx.metadata?.isOutflow === false;
                  const isTransferOut = tx.type === TransactionType.TRANSFER && tx.metadata?.isOutflow === true;

                  return (
                    <div key={tx._id} className="p-3.5 space-y-2.5">
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 shrink-0">
                            {renderTypeIcon(tx.type)}
                          </div>
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 dark:text-slate-100 text-sm truncate">
                              {tx.description}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                              {new Date(tx.transactionDate).toLocaleDateString('en-IN', {
                                month: 'short',
                                day: 'numeric',
                                year: 'numeric',
                              })}
                              {tx.payee ? ` · ${tx.payee}` : ''}
                            </div>
                          </div>
                        </div>

                        <div
                          className={`text-sm font-bold whitespace-nowrap shrink-0 ${isIncome || isTransferIn
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : isTransferOut
                              ? 'text-blue-600 dark:text-sky-400'
                              : 'text-rose-600 dark:text-rose-400'
                            }`}
                        >
                          {isIncome || isTransferIn ? '+' : '-'}
                          {formatINR(tx.amount)}
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-xs pt-1">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <span className="text-slate-500 dark:text-slate-400 truncate max-w-[120px]">
                            {tx.accountId?.name}
                          </span>
                          {tx.splits && tx.splits.length > 0 ? (
                            <span className="px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-500/10 text-blue-700 dark:text-blue-300 font-medium">
                              Split ({tx.splits.length})
                            </span>
                          ) : tx.categoryId ? (
                            <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 truncate max-w-[120px]">
                              {tx.categoryId.name}
                            </span>
                          ) : null}
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleOpenDetails(tx)}
                            aria-label="View transaction details"
                            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(tx)}
                            aria-label="Edit transaction"
                            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenDelete(tx)}
                            aria-label="Delete transaction"
                            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Pagination Toolbar */}
              <div className="p-3.5 sm:p-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <div>
                  Page <span className="font-semibold text-slate-900 dark:text-slate-200">{page}</span> of{' '}
                  <span className="font-semibold text-slate-900 dark:text-slate-200">{totalPages}</span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Previous
                  </button>
                  <button
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    Next
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* MODAL: Record Transaction */}
        {isCreateModalOpen && (
          <div className="fixed inset-0 z-50 bg-black/35 dark:bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
            <div className="bg-white dark:bg-[#111827] border-t sm:border border-slate-200 dark:border-slate-800 rounded-t-2xl sm:rounded-2xl w-full max-w-lg p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] sm:pb-6 space-y-4 max-h-[90dvh] overflow-y-auto shadow-2xl">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <h3 className="text-lg font-bold text-white flex items-center gap-2">
                  <Receipt className="w-5 h-5 text-emerald-400" />
                  <Receipt className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                  Record Transaction
                </h3>
                <button
                  onClick={() => setIsCreateModalOpen(false)}
                  className="text-slate-400 hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {formError && (
                <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <form onSubmit={handleSubmitCreate} className="space-y-4 text-sm">
                {/* Type Switcher */}
                <div>
                  <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                    Transaction Type
                  </label>
                  <div className="grid grid-cols-4 gap-1.5 p-1 bg-slate-50 dark:bg-slate-950 rounded-lg border border-slate-200 dark:border-slate-800 text-xs">
                    {[
                      TransactionType.EXPENSE,
                      TransactionType.INCOME,
                      TransactionType.REFUND,
                      TransactionType.ADJUSTMENT,
                    ].map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setFormType(t)}
                        className={`min-h-[38px] py-1.5 rounded font-medium transition-colors cursor-pointer ${formType === t
                          ? 'bg-blue-600 text-white font-bold'
                          : 'text-slate-400 hover:text-slate-200'
                          }`}
                      >
                        {t.charAt(0) + t.slice(1).toLowerCase()}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Account & Amount */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                      Account *
                    </label>
                    <CustomSelect
                      value={formAccountId}
                      onChange={(e) => setFormAccountId(e.target.value)}
                      required
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-600"
                    >
                      {accounts.map((acc) => (
                        <option key={acc._id} value={acc._id}>
                          {acc.name} ({acc.accountType})
                        </option>
                      ))}
                    </CustomSelect>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                      Amount (₹) *
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      placeholder="0.00"
                      value={formAmount}
                      onChange={(e) => setFormAmount(e.target.value)}
                      required
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-600 font-mono"
                    />
                  </div>
                </div>

                {/* Description & Date */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                      Description *
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Grocery shopping at DMart"
                      value={formDescription}
                      onChange={(e) => setFormDescription(e.target.value)}
                      required
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-600"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                      Date *
                    </label>
                    <input
                      type="date"
                      value={formDate}
                      onChange={(e) => setFormDate(e.target.value)}
                      required
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-600"
                    />
                  </div>
                </div>

                {/* Split Toggle */}
                <div className="pt-2 border-t border-slate-800">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Split className="w-4 h-4 text-purple-400" />
                      <span className="text-xs font-semibold text-slate-300">
                        Split into Multiple Categories
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      checked={isSplitMode}
                      onChange={(e) => {
                        setIsSplitMode(e.target.checked);
                        if (e.target.checked && formSplits.length === 0) {
                          handleAddSplitRow();
                          handleAddSplitRow();
                        }
                      }}
                      className="rounded bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-blue-600 focus:ring-0 cursor-pointer"
                    />
                  </div>

                  {isSplitMode ? (
                    <div className="mt-3 space-y-2 bg-slate-50 dark:bg-slate-950/70 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                      <div className="flex items-center justify-between text-xs pb-1 border-b border-slate-800">
                        <span className="text-slate-400">Category Splits</span>
                        <span
                          className={`font-semibold font-mono ${getSplitRemaining() === 0 ? 'text-emerald-400' : 'text-amber-400'
                            }`}
                        >
                          Remaining: ₹{getSplitRemaining().toFixed(2)}
                        </span>
                      </div>

                      {formSplits.map((split, idx) => (
                        <div key={idx} className="flex items-center gap-2">
                          <CustomSelect
                            value={split.categoryId}
                            onChange={(e) => handleUpdateSplitRow(idx, 'categoryId', e.target.value)}
                            className="flex-1 px-2.5 py-1.5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded text-xs text-slate-800 dark:text-slate-200"
                          >
                            {categories.map((c) => (
                              <option key={c._id} value={c._id}>
                                {c.name}
                              </option>
                            ))}
                          </CustomSelect>
                          <input
                            type="number"
                            step="0.01"
                            placeholder="₹ Amount"
                            value={split.amount}
                            onChange={(e) => handleUpdateSplitRow(idx, 'amount', e.target.value)}
                            className="w-28 px-2.5 py-1.5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded text-xs text-slate-800 dark:text-slate-200 font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => handleRemoveSplitRow(idx)}
                            className="p-1.5 text-slate-400 hover:text-rose-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}

                      <button
                        type="button"
                        onClick={handleAddSplitRow}
                        className="text-xs text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 font-medium flex items-center gap-1 mt-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" /> Add Another Split Item
                      </button>
                    </div>
                  ) : (
                    <div className="mt-3">
                      <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                        Category
                      </label>
                      <CustomSelect
                        value={formCategoryId}
                        onChange={(e) => setFormCategoryId(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-600"
                      >
                        <option value="">Select Category (Optional)</option>
                        {categories
                          .filter(
                            (c) =>
                              c.type ===
                              (formType === TransactionType.INCOME ? 'INCOME' : 'EXPENSE')
                          )
                          .map((cat) => (
                            <option key={cat._id} value={cat._id}>
                              {cat.name}
                            </option>
                          ))}
                      </CustomSelect>
                    </div>
                  )}
                </div>

                {/* Payee & Notes */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                      Payee / Merchant
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Amazon, Swiggy, Netflix"
                      value={formPayee}
                      onChange={(e) => setFormPayee(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                      Notes
                    </label>
                    <input
                      type="text"
                      placeholder="Optional memo..."
                      value={formNotes}
                      onChange={(e) => setFormNotes(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-600"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => setIsCreateModalOpen(false)}
                    className="px-4 py-2 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold cursor-pointer transition-colors disabled:opacity-50"
                  >
                    {isSubmitting ? 'Recording...' : 'Record Transaction'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL: Inter-Account Transfer */}
        {isTransferModalOpen && (
          <div className="fixed inset-0 z-50 bg-black/35 dark:bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md p-6 space-y-4 my-8 shadow-2xl">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <h3 className="text-lg font-bold text-white flex items-center gap-2">
                  <ArrowRightLeft className="w-5 h-5 text-sky-400" />
                  Inter-Account Transfer
                </h3>
                <button
                  onClick={() => setIsTransferModalOpen(false)}
                  className="text-slate-400 hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {formError && (
                <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <form onSubmit={handleSubmitTransfer} className="space-y-4 text-sm">
                <div>
                  <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                    Source Account (Debit) *
                  </label>
                  <CustomSelect
                    value={transferSourceId}
                    onChange={(e) => setTransferSourceId(e.target.value)}
                    required
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200 focus:outline-none focus:border-sky-500"
                  >
                    {accounts.map((acc) => (
                      <option key={acc._id} value={acc._id}>
                        {acc.name} ({acc.accountType})
                      </option>
                    ))}
                  </CustomSelect>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                    Destination Account (Credit) *
                  </label>
                  <CustomSelect
                    value={transferDestId}
                    onChange={(e) => setTransferDestId(e.target.value)}
                    required
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200 focus:outline-none focus:border-sky-500"
                  >
                    {accounts.map((acc) => (
                      <option key={acc._id} value={acc._id}>
                        {acc.name} ({acc.accountType})
                      </option>
                    ))}
                  </CustomSelect>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                      Amount (₹) *
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      placeholder="0.00"
                      value={transferAmount}
                      onChange={(e) => setTransferAmount(e.target.value)}
                      required
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200 focus:outline-none focus:border-sky-500 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                      Date *
                    </label>
                    <input
                      type="date"
                      value={transferDate}
                      onChange={(e) => setTransferDate(e.target.value)}
                      required
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200 focus:outline-none focus:border-sky-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                    Description / Memo *
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Credit Card Bill payment or Savings fund"
                    value={transferDesc}
                    onChange={(e) => setTransferDesc(e.target.value)}
                    required
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200 focus:outline-none focus:border-sky-500"
                  />
                </div>

                <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => setIsTransferModalOpen(false)}
                    className="px-4 py-2 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="px-5 py-2 rounded-lg bg-sky-500 hover:bg-sky-600 text-slate-950 font-semibold cursor-pointer transition-colors disabled:opacity-50"
                  >
                    {isSubmitting ? 'Transferring...' : 'Execute Transfer'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL: View Details */}
        {isDetailsModalOpen && activeTransaction && (
          <div className="fixed inset-0 z-50 bg-black/35 dark:bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-lg p-6 space-y-4 my-8 shadow-2xl">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <h3 className="text-lg font-bold text-white flex items-center gap-2">
                  <Eye className="w-5 h-5 text-emerald-400" />
                  <Eye className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                  Ledger Transaction Details
                </h3>
                <button
                  onClick={() => setIsDetailsModalOpen(false)}
                  className="text-slate-400 hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-3 text-sm">
                <div className="grid grid-cols-2 gap-3 p-3 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800">
                  <div>
                    <div className="text-xs text-slate-500">Amount</div>
                    <div className="text-xl font-bold font-mono text-emerald-400">
                      {formatINR(activeTransaction.amount)}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500">Transaction Type</div>
                    <div className="font-semibold text-slate-200">{activeTransaction.type}</div>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex justify-between border-b border-slate-800/60 pb-1.5">
                    <span className="text-slate-400">Description:</span>
                    <span className="font-medium text-slate-200">{activeTransaction.description}</span>
                  </div>
                  <div className="flex justify-between border-b border-slate-800/60 pb-1.5">
                    <span className="text-slate-400">Account:</span>
                    <span className="font-medium text-slate-200">{activeTransaction.accountId?.name}</span>
                  </div>
                  <div className="flex justify-between border-b border-slate-800/60 pb-1.5">
                    <span className="text-slate-400">Category:</span>
                    <span className="font-medium text-slate-200">
                      {activeTransaction.categoryId?.name || 'Uncategorized'}
                    </span>
                  </div>
                  <div className="flex justify-between border-b border-slate-800/60 pb-1.5">
                    <span className="text-slate-400">Date:</span>
                    <span className="font-medium text-slate-200">
                      {new Date(activeTransaction.transactionDate).toLocaleDateString('en-IN', {
                        weekday: 'long',
                        year: 'numeric',
                        month: 'long',
                        day: 'numeric',
                      })}
                    </span>
                  </div>
                  {activeTransaction.payee && (
                    <div className="flex justify-between border-b border-slate-800/60 pb-1.5">
                      <span className="text-slate-400">Payee:</span>
                      <span className="font-medium text-slate-200">{activeTransaction.payee}</span>
                    </div>
                  )}
                  {activeTransaction.notes && (
                    <div className="flex justify-between border-b border-slate-800/60 pb-1.5">
                      <span className="text-slate-400">Notes:</span>
                      <span className="font-medium text-slate-200">{activeTransaction.notes}</span>
                    </div>
                  )}
                </div>

                {/* Splits Breakdown */}
                {activeTransaction.splits && activeTransaction.splits.length > 0 && (
                  <div className="mt-3 space-y-2 bg-slate-50 dark:bg-slate-950 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                    <div className="text-xs font-semibold text-purple-400 flex items-center gap-1">
                      <Split className="w-3.5 h-3.5" />
                      Split Category Allocations
                    </div>
                    <div className="divide-y divide-slate-800/80 text-xs">
                      {activeTransaction.splits.map((s, idx) => (
                        <div key={idx} className="py-1.5 flex justify-between items-center">
                          <span className="text-slate-300">{s.categoryId?.name || 'Category'}</span>
                          <span className="font-mono text-slate-100 font-semibold">
                            {formatINR(s.amount)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-slate-800 flex justify-end">
                <button
                  onClick={() => setIsDetailsModalOpen(false)}
                  className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-medium cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        {/* MODAL: Edit Transaction */}
        {isEditModalOpen && activeTransaction && (
          <div className="fixed inset-0 z-50 bg-black/35 dark:bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-lg p-6 space-y-4 my-8 shadow-2xl">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <h3 className="text-lg font-bold text-white flex items-center gap-2">
                  <Edit2 className="w-5 h-5 text-emerald-400" />
                  <Edit2 className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                  Edit Transaction
                </h3>
                <button
                  onClick={() => setIsEditModalOpen(false)}
                  className="text-slate-400 hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {formError && (
                <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <form onSubmit={handleSubmitEdit} className="space-y-4 text-sm">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                      Amount (₹) *
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={formAmount}
                      onChange={(e) => setFormAmount(e.target.value)}
                      required
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-600 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                      Date *
                    </label>
                    <input
                      type="date"
                      value={formDate}
                      onChange={(e) => setFormDate(e.target.value)}
                      required
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-600"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                    Description *
                  </label>
                  <input
                    type="text"
                    value={formDescription}
                    onChange={(e) => setFormDescription(e.target.value)}
                    required
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                    Category
                  </label>
                  <CustomSelect
                    value={formCategoryId}
                    onChange={(e) => setFormCategoryId(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-600"
                  >
                    <option value="">Select Category (Optional)</option>
                    {categories.map((c) => (
                      <option key={c._id} value={c._id}>
                        {c.name} ({c.type})
                      </option>
                    ))}
                  </CustomSelect>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                      Payee
                    </label>
                    <input
                      type="text"
                      value={formPayee}
                      onChange={(e) => setFormPayee(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                      Notes
                    </label>
                    <input
                      type="text"
                      value={formNotes}
                      onChange={(e) => setFormNotes(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-600"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => setIsEditModalOpen(false)}
                    className="px-4 py-2 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold cursor-pointer transition-colors disabled:opacity-50"
                  >
                    {isSubmitting ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* MODAL: Delete Confirmation */}
        {isDeleteModalOpen && activeTransaction && (
          <div className="fixed inset-0 z-50 bg-black/35 dark:bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
            <div className="bg-white dark:bg-[#111827] border-t sm:border border-slate-200 dark:border-slate-800 rounded-t-2xl sm:rounded-2xl w-full max-w-md p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] sm:pb-6 space-y-4 shadow-2xl">
              <div className="w-12 h-12 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400 mx-auto">
                <Trash2 className="w-6 h-6" />
              </div>

              <div className="text-center space-y-1">
                <h3 className="text-lg font-bold text-white">Delete Transaction?</h3>
                <p className="text-sm text-slate-400">
                  Are you sure you want to delete &ldquo;{activeTransaction.description}&rdquo; (
                  {formatINR(activeTransaction.amount)})?
                </p>
                {activeTransaction.type === TransactionType.TRANSFER && (
                  <div className="p-3 mt-2 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-400 text-xs text-left">
                    This transaction is part of an inter-account transfer. Deleting it will atomically
                    remove both the debit and credit legs of the transfer.
                  </div>
                )}
              </div>

              <div className="flex items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsDeleteModalOpen(false)}
                  className="px-4 py-2 rounded-lg text-slate-300 hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSubmitDelete}
                  disabled={isSubmitting}
                  className="px-5 py-2 rounded-lg bg-rose-500 hover:bg-rose-600 text-white font-semibold cursor-pointer transition-colors disabled:opacity-50"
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

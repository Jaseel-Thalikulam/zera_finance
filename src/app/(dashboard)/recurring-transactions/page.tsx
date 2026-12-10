'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Plus,
  RefreshCw,
  Play,
  SkipForward,
  Pause,
  XCircle,
  AlertCircle,
  Repeat,
  CheckCircle2,
  Clock,
  Pencil,
} from 'lucide-react';
import {
  CategoryType,
  Currency,
  OccurrenceStatus,
  RecurrenceExecutionMode,
  RecurrenceFrequency,
  RecurrenceMissedPolicy,
  RecurringStatus,
  TransactionType,
} from '@/types/enums';
import {
  RecurringOccurrenceItem,
  RecurringTransactionItem,
} from '@/types/recurring';
import { MoneyUtil } from '@/lib/utils/money';
import { CustomSelect } from '@/components/ui/CustomSelect';

interface AccountOption {
  _id: string;
  name: string;
  currency: Currency;
  isArchived?: boolean;
}

interface CategoryOption {
  _id: string;
  name: string;
  type: CategoryType;
}

const FREQUENCY_LABELS: Record<RecurrenceFrequency, string> = {
  [RecurrenceFrequency.DAILY]: 'Daily',
  [RecurrenceFrequency.WEEKLY]: 'Weekly',
  [RecurrenceFrequency.BIWEEKLY]: 'Every 2 Weeks',
  [RecurrenceFrequency.MONTHLY]: 'Monthly',
  [RecurrenceFrequency.QUARTERLY]: 'Quarterly',
  [RecurrenceFrequency.SEMI_ANNUAL]: 'Every 6 Months',
  [RecurrenceFrequency.YEARLY]: 'Yearly',
  [RecurrenceFrequency.CUSTOM_DAYS]: 'Custom (Days)',
};

const extractDecimalString = (val: unknown): string => {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : '';
  if (typeof val === 'object') {
    const obj = val as { $numberDecimal?: unknown };
    if (typeof obj.$numberDecimal === 'string') return obj.$numberDecimal;
  }
  return '';
};

const toDateInputValue = (isoOrDate: string | null | undefined): string => {
  if (!isoOrDate) return '';
  const d = new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().split('T')[0];
};

export default function RecurringTransactionsPage() {
  const [rules, setRules] = useState<RecurringTransactionItem[]>([]);
  const [occurrences, setOccurrences] = useState<RecurringOccurrenceItem[]>([]);
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [overrideAmounts, setOverrideAmounts] = useState<Record<string, string>>({});

  // Unified Create / Edit Modal state
  const [showModal, setShowModal] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [formName, setFormName] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [formType, setFormType] = useState<'INCOME' | 'EXPENSE' | 'TRANSFER'>(TransactionType.EXPENSE);
  const [formAmount, setFormAmount] = useState('');
  const [formAccountId, setFormAccountId] = useState('');
  const [formDestAccountId, setFormDestAccountId] = useState('');
  const [formCategoryId, setFormCategoryId] = useState('');
  const [formFrequency, setFormFrequency] = useState<RecurrenceFrequency>(RecurrenceFrequency.MONTHLY);
  const [formInterval, setFormInterval] = useState(1);
  const [formStartDate, setFormStartDate] = useState('2026-11-01');
  const [formEndDate, setFormEndDate] = useState('');
  const [formNextOccurrenceDate, setFormNextOccurrenceDate] = useState('');
  const [formStatus, setFormStatus] = useState<RecurringStatus.ACTIVE | RecurringStatus.PAUSED>(
    RecurringStatus.ACTIVE
  );
  const [formMode, setFormMode] = useState<RecurrenceExecutionMode>(RecurrenceExecutionMode.MANUAL);
  const [formMissedPolicy, setFormMissedPolicy] = useState<RecurrenceMissedPolicy>(
    RecurrenceMissedPolicy.REQUIRE_MANUAL_CONFIRMATION
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);

  const fetchAll = useCallback(async () => {
    try {
      const [recRes, accRes, catRes] = await Promise.all([
        fetch('/api/v1/recurring-transactions'),
        fetch('/api/v1/accounts'),
        fetch('/api/v1/categories'),
      ]);

      const [recJson, accJson, catJson] = await Promise.all([
        recRes.json(),
        accRes.json(),
        catRes.json(),
      ]);

      if (!recRes.ok || !recJson.success) {
        throw new Error(recJson?.error?.message || 'Failed to load recurring rules.');
      }

      setRules(recJson.data.rules || []);
      setOccurrences(recJson.data.dueOccurrences || []);

      if (accRes.ok && accJson.success) {
        setAccounts((accJson.data.accounts || []).filter((a: AccountOption) => !a.isArchived));
      }
      if (catRes.ok && catJson.success) {
        setCategories(catJson.data.categories || []);
      }
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load recurring transactions.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      if (!cancelled) {
        await fetchAll();
      }
    }
    init();
    return () => {
      cancelled = true;
    };
  }, [fetchAll]);

  const handleRefresh = () => {
    setIsLoading(true);
    fetchAll();
  };

  const openCreateModal = () => {
    const today = new Date().toISOString().split('T')[0];
    setEditingRuleId(null);
    setFormName('');
    setFormDesc('');
    setFormType(TransactionType.EXPENSE);
    setFormAmount('');
    setFormAccountId(accounts[0]?._id || '');
    setFormDestAccountId('');
    setFormCategoryId('');
    setFormFrequency(RecurrenceFrequency.MONTHLY);
    setFormInterval(1);
    setFormStartDate(today);
    setFormEndDate('');
    setFormNextOccurrenceDate('');
    setFormStatus(RecurringStatus.ACTIVE);
    setFormMode(RecurrenceExecutionMode.MANUAL);
    setFormMissedPolicy(RecurrenceMissedPolicy.REQUIRE_MANUAL_CONFIRMATION);
    setFormError(null);
    setShowModal(true);
  };

    const openEditModal = (rule: RecurringTransactionItem) => {
      setEditingRuleId(rule.id);
      setFormName(rule.name);
      setFormDesc(rule.description || '');
      setFormType(rule.type as 'INCOME' | 'EXPENSE' | 'TRANSFER');
      setFormAmount(extractDecimalString(rule.amount));
      setFormAccountId(rule.accountId);
      setFormDestAccountId(rule.destinationAccountId || '');
      setFormCategoryId(rule.categoryId || '');
      setFormFrequency(rule.frequency);
      setFormInterval(rule.interval || 1);
      setFormStartDate(toDateInputValue(rule.startDate));
      setFormEndDate(toDateInputValue(rule.endDate));
      setFormNextOccurrenceDate(toDateInputValue(rule.nextOccurrenceDate));
      setFormStatus(
        rule.status === RecurringStatus.PAUSED ? RecurringStatus.PAUSED : RecurringStatus.ACTIVE
      );
      setFormMode(rule.executionMode);
      setFormMissedPolicy(rule.missedPolicy);
      setFormError(null);
      setShowModal(true);
    };

    const handleSaveRule = async (e: React.FormEvent) => {
      e.preventDefault();
      setFormError(null);
      setIsSubmitting(true);
      try {
          const isEditing = Boolean(editingRuleId);
          const endpoint = isEditing
            ? `/api/v1/recurring-transactions/${editingRuleId}`
            : '/api/v1/recurring-transactions';
          const method = isEditing ? 'PATCH' : 'POST';

          const payload: Record<string, unknown> = {
          name: formName,
          description: formDesc || formName,
          type: formType,
          amount: formAmount,
          accountId: formAccountId,
          destinationAccountId: formType === TransactionType.TRANSFER ? formDestAccountId : null,
          categoryId: formType !== TransactionType.TRANSFER && formCategoryId ? formCategoryId : null,
          frequency: formFrequency,
          interval: Math.max(1, Number(formInterval) || 1),
          startDate: formStartDate,
          endDate: formEndDate || null,
          executionMode: formMode,
          missedPolicy: formMissedPolicy,
        };

        if (isEditing) {
          payload.status = formStatus;
          payload.nextOccurrenceDate = formNextOccurrenceDate || null;
        }

        const res = await fetch(endpoint, {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(
            json?.error?.message ||
            (isEditing ? 'Failed to update recurring rule.' : 'Failed to create recurring rule.')
          );
        }
        setShowModal(false);
        setEditingRuleId(null);
        setFormName('');
        setFormDesc('');
        setFormAmount('');
        await fetchAll();
      } catch (err: unknown) {
        setFormError(
          err instanceof Error
            ? err.message
            : editingRuleId
              ? 'Failed to update rule.'
              : 'Failed to create rule.'
        );
      } finally {
        setIsSubmitting(false);
      }
    };

    const handleExecuteOccurrence = async (occ: RecurringOccurrenceItem) => {
      setActionBusyId(occ.id);
      setError(null);
      try {
        const override = overrideAmounts[occ.id];
        const res = await fetch(`/api/v1/recurring-transactions/${occ.recurringTransactionId}/execute`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            occurrenceId: occ.id,
            ...(override ? { overrideAmount: override } : {}),
          }),
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json?.error?.message || 'Execution failed.');
        }
        await fetchAll();
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Execution failed.');
      } finally {
        setActionBusyId(null);
      }
    };

    const handleSkipOccurrence = async (occ: RecurringOccurrenceItem) => {
      setActionBusyId(occ.id);
      setError(null);
      try {
        const res = await fetch(`/api/v1/recurring-transactions/${occ.recurringTransactionId}/skip`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ occurrenceId: occ.id }),
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json?.error?.message || 'Skip failed.');
        }
        await fetchAll();
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Skip failed.');
      } finally {
        setActionBusyId(null);
      }
    };

    const handlePauseResume = async (rule: RecurringTransactionItem) => {
      setActionBusyId(rule.id);
      const endpoint = rule.status === RecurringStatus.PAUSED ? 'resume' : 'pause';
      try {
        const res = await fetch(`/api/v1/recurring-transactions/${rule.id}/${endpoint}`, {
          method: 'POST',
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json?.error?.message || `Failed to ${endpoint} rule.`);
        }
        await fetchAll();
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Operation failed.');
      } finally {
        setActionBusyId(null);
      }
    };

    const handleCancelConfirm = async () => {
      if (!confirmCancelId) return;
      setActionBusyId(confirmCancelId);
      try {
        const res = await fetch(`/api/v1/recurring-transactions/${confirmCancelId}`, {
          method: 'DELETE',
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
          throw new Error(json?.error?.message || 'Failed to cancel rule.');
        }
        setConfirmCancelId(null);
        await fetchAll();
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Failed to cancel rule.');
      } finally {
        setActionBusyId(null);
      }
    };

    const filteredCategories = categories.filter((c) =>
      formType === TransactionType.INCOME
        ? c.type === CategoryType.INCOME
        : c.type === CategoryType.EXPENSE
    );

    const dueAndFailed = occurrences.filter(
      (o) => o.status === OccurrenceStatus.DUE || o.status === OccurrenceStatus.FAILED
    );
    const upcoming = occurrences.filter((o) => o.status === OccurrenceStatus.UPCOMING);

    return (
      <div className="px-3.5 py-4 sm:p-6 lg:p-8 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:pb-8 max-w-7xl mx-auto w-full min-w-0 space-y-8">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-slate-800 pb-6">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
              Recurring Transactions
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-1">
              Automate regular income, expenses, and transfers or confirm scheduled occurrences manually
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleRefresh}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-white"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-lg shadow-blue-600/20"
            >
              <Plus className="w-4 h-4" />
              New Recurring Rule
            </button>
          </div>
        </div>

        {error && (
          <div className="flex items-center justify-between p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={handleRefresh}
              className="px-3 py-1 rounded-lg bg-rose-500/20 font-semibold"
            >
              Retry
            </button>
          </div>
        )}

        {/* Due / Overdue / Failed Confirmation Queue */}
        {dueAndFailed.length > 0 && (
          <div className="p-5 rounded-2xl bg-amber-950/15 border border-amber-500/30 space-y-4">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-400" />
              <h2 className="text-sm font-semibold text-amber-300 uppercase tracking-wider">
                Due & Pending Confirmation ({dueAndFailed.length})
              </h2>
            </div>

            <div className="space-y-2.5">
              {dueAndFailed.map((occ) => (
                <div
                  key={occ.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-white">
                        {occ.recurringName || 'Scheduled Transaction'}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${occ.status === OccurrenceStatus.FAILED
                          ? 'bg-rose-500/15 text-rose-400 border border-rose-500/30'
                          : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                          }`}
                      >
                        {occ.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400">
                      Scheduled:{' '}
                      {new Date(occ.scheduledDate).toLocaleDateString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                        timeZone: 'Asia/Kolkata',
                      })}
                      {occ.errorMessage && (
                        <span className="ml-2 text-rose-400">• {occ.errorMessage}</span>
                      )}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="number"
                      step="0.01"
                      placeholder={occ.amount}
                      value={overrideAmounts[occ.id] ?? ''}
                      onChange={(e) =>
                        setOverrideAmounts((prev) => ({ ...prev, [occ.id]: e.target.value }))
                      }
                      className="w-28 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white font-mono text-right"
                      aria-label="Override amount"
                    />
                    <button
                      type="button"
                      disabled={actionBusyId === occ.id}
                      onClick={() => handleExecuteOccurrence(occ)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Confirm
                    </button>
                    <button
                      type="button"
                      disabled={actionBusyId === occ.id}
                      onClick={() => handleSkipOccurrence(occ)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold"
                    >
                      <SkipForward className="w-3.5 h-3.5" />
                      Skip
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Rules List */}
        {isLoading && rules.length === 0 ? (
          <div className="space-y-4 animate-pulse">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="h-24 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800" />
            ))}
          </div>
        ) : rules.length === 0 ? (
          <div className="p-12 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-sky-500/10 border border-sky-500/20 flex items-center justify-center mx-auto">
              <Repeat className="w-6 h-6 text-sky-400" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">No Recurring Transactions Yet</h2>
              <p className="text-xs text-slate-400 mt-1">
                Set up salary deposits, rent payments, SIP transfers, or utility bills.
              </p>
            </div>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-blue-600 text-white text-xs font-bold"
            >
              <Plus className="w-4 h-4" />
              Create Recurring Rule
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {rules.map((rule) => (
              <div
                key={rule.id}
                className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-lg space-y-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-white truncate">{rule.name}</h3>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">
                        {rule.status}
                      </span>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-300 border border-sky-500/20">
                        {rule.executionMode}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5 truncate">
                      {rule.accountName}
                      {rule.destinationAccountName ? ` → ${rule.destinationAccountName}` : ''}
                      {rule.categoryName ? ` • ${rule.categoryName}` : ''}
                    </p>
                  </div>

                  <p
                    className={`text-base font-bold font-mono shrink-0 ${rule.type === TransactionType.INCOME
                      ? 'text-emerald-400'
                      : rule.type === TransactionType.TRANSFER
                        ? 'text-sky-400'
                        : 'text-white'
                      }`}
                  >
                    {rule.type === TransactionType.INCOME ? '+' : ''}
                    {MoneyUtil.format(rule.amount, rule.currency)}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 pt-2 border-t border-slate-800/70">
                  <span>
                    {FREQUENCY_LABELS[rule.frequency]}
                    {rule.nextOccurrenceDate
                      ? ` • Next: ${new Date(rule.nextOccurrenceDate).toLocaleDateString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                        timeZone: 'Asia/Kolkata',
                      })}`
                      : ' • Completed'}
                  </span>

                  {rule.status !== RecurringStatus.CANCELLED &&
                    rule.status !== RecurringStatus.COMPLETED && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(rule)}
                          aria-label={`Edit ${rule.name}`}
                          className="min-h-[40px] inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-blue-700 dark:bg-slate-800 dark:hover:bg-blue-500/15 dark:text-slate-200 dark:hover:text-blue-300 text-xs font-medium transition-colors cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          disabled={actionBusyId === rule.id}
                          onClick={() => handlePauseResume(rule)}
                          className="min-h-[40px] inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 text-xs font-medium transition-colors cursor-pointer"
                        >
                          {rule.status === RecurringStatus.PAUSED ? (
                            <>
                              <Play className="w-3.5 h-3.5 text-emerald-500 dark:text-emerald-400" />
                              Resume
                            </>
                          ) : (
                            <>
                              <Pause className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
                              Pause
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmCancelId(rule.id)}
                          className="min-h-[40px] inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-500/10 dark:hover:bg-rose-500/20 dark:text-rose-300 text-xs font-medium transition-colors cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Cancel
                        </button>
                      </div>
                    )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Upcoming Queue */}
        {upcoming.length > 0 && (
          <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-3">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
              Upcoming Scheduled Occurrences
            </h3>
            <div className="divide-y divide-slate-800/60 text-xs">
              {upcoming.map((occ) => (
                <div key={occ.id} className="py-2.5 flex items-center justify-between">
                  <div>
                    <span className="font-semibold text-white">{occ.recurringName}</span>
                    <span className="ml-2 text-slate-400">
                      {new Date(occ.scheduledDate).toLocaleDateString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                        timeZone: 'Asia/Kolkata',
                      })}
                    </span>
                  </div>
                  <span className="font-mono font-semibold text-slate-200">
                    {MoneyUtil.format(occ.amount, occ.currency || Currency.INR)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Create Modal */}
        {showModal && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/35 dark:bg-black/60 backdrop-blur-sm p-0 sm:p-4">
              <div className="w-full max-w-lg max-h-[92dvh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] sm:pb-6 space-y-4 shadow-2xl">
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                  {editingRuleId ? 'Edit Recurring Rule' : 'Create Recurring Rule'}
                </h2>
                {formError && (
                    <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 dark:bg-rose-500/10 dark:border-rose-500/30 dark:text-rose-300">
                      {formError}
                    </div>
            )}
                      <form onSubmit={handleSaveRule} className="space-y-3.5">
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs text-slate-300 mb-1">Rule Name</label>
                            <input
                              type="text"
                              required
                              value={formName}
                              onChange={(e) => setFormName(e.target.value)}
                              placeholder="e.g. Monthly Rent"
                              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-xs text-slate-300 mb-1">Type</label>
                            <CustomSelect
                              value={formType}
                              onChange={(e) =>
                                setFormType(e.target.value as 'INCOME' | 'EXPENSE' | 'TRANSFER')
                              }
                              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white"
                            >
                              <option value={TransactionType.EXPENSE}>Expense</option>
                              <option value={TransactionType.INCOME}>Income</option>
                              <option value={TransactionType.TRANSFER}>Transfer</option>
                            </CustomSelect>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs text-slate-300 mb-1">Amount</label>
                            <input
                              type="number"
                              step="0.01"
                              min="0.01"
                              required
                              value={formAmount}
                              onChange={(e) => setFormAmount(e.target.value)}
                              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-xs text-slate-300 mb-1">Account</label>
                            <CustomSelect
                              required
                              value={formAccountId}
                              onChange={(e) => setFormAccountId(e.target.value)}
                              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white"
                            >
                              {accounts.map((a) => (
                                <option key={a._id} value={a._id}>
                                  {a.name} ({a.currency})
                                </option>
                              ))}
                            </CustomSelect>
                          </div>
                        </div>

                        {formType === TransactionType.TRANSFER ? (
                          <div>
                            <label className="block text-xs text-slate-300 mb-1">Destination Account</label>
                            <CustomSelect
                              required
                              value={formDestAccountId}
                              onChange={(e) => setFormDestAccountId(e.target.value)}
                              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white"
                            >
                              <option value="">Select destination account...</option>
                              {accounts
                                .filter((a) => a._id !== formAccountId)
                                .map((a) => (
                                  <option key={a._id} value={a._id}>
                                    {a.name} ({a.currency})
                                  </option>
                                ))}
                            </CustomSelect>
                          </div>
                        ) : (
                          <div>
                            <label className="block text-xs text-slate-300 mb-1">Category</label>
                            <CustomSelect
                              value={formCategoryId}
                              onChange={(e) => setFormCategoryId(e.target.value)}
                              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white"
                            >
                              <option value="">Select category...</option>
                              {filteredCategories.map((c) => (
                                <option key={c._id} value={c._id}>
                                  {c.name}
                                </option>
                              ))}
                            </CustomSelect>
                          </div>
                        )}

                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                            <div>
                              <label className="block text-xs text-slate-600 dark:text-slate-300 mb-1">Frequency</label>
                              <CustomSelect
                                value={formFrequency}
                                onChange={(e) => setFormFrequency(e.target.value as RecurrenceFrequency)}
                                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
                              >
                                {Object.values(RecurrenceFrequency).map((f) => (
                                  <option key={f} value={f}>
                                    {FREQUENCY_LABELS[f]}
                                  </option>
                                ))}
                              </CustomSelect>
                            </div>
                            <div>
                              <label className="block text-xs text-slate-600 dark:text-slate-300 mb-1">Interval</label>
                              <input
                                type="number"
                                min={1}
                                max={365}
                                required
                                value={formInterval}
                                onChange={(e) => setFormInterval(Math.max(1, Number(e.target.value) || 1))}
                                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white font-mono"
                              />
                            </div>
                            <div className="col-span-2 sm:col-span-1">
                              <label className="block text-xs text-slate-600 dark:text-slate-300 mb-1">Start Date</label>
                              <input
                                type="date"
                                required
                                value={formStartDate}
                                onChange={(e) => setFormStartDate(e.target.value)}
                                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
                              />
                            </div>
                          </div>

                          <div className={`grid gap-3 ${editingRuleId ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-1'}`}>
                            {editingRuleId && (
                              <div>
                                <label className="block text-xs text-slate-600 dark:text-slate-300 mb-1">Next Due Date</label>
                                <input
                                  type="date"
                                  value={formNextOccurrenceDate}
                                  onChange={(e) => setFormNextOccurrenceDate(e.target.value)}
                                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
                                />
                              </div>
                            )}
                            <div>
                              <label className="block text-xs text-slate-600 dark:text-slate-300 mb-1">End Date (Opt.)</label>
                              <input
                                type="date"
                                value={formEndDate}
                                onChange={(e) => setFormEndDate(e.target.value)}
                                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
                              />
                            </div>
                            {editingRuleId && (
                              <div>
                                <label className="block text-xs text-slate-600 dark:text-slate-300 mb-1">Status</label>
                                <CustomSelect
                                  value={formStatus}
                                  onChange={(e) =>
                                    setFormStatus(e.target.value as RecurringStatus.ACTIVE | RecurringStatus.PAUSED)
                                  }
                                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
                                >
                                  <option value={RecurringStatus.ACTIVE}>Active</option>
                                  <option value={RecurringStatus.PAUSED}>Paused</option>
                                </CustomSelect>
                              </div>
                            )}
                          </div>

                          <div className="grid grid-cols-2 gap-3">
                            <div>
                              <label className="block text-xs text-slate-300 mb-1">Execution Mode</label>
                              <CustomSelect
                                value={formMode}
                                onChange={(e) => setFormMode(e.target.value as RecurrenceExecutionMode)}
                                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
                              >
                                <option value={RecurrenceExecutionMode.MANUAL}>Manual Confirmation</option>
                                <option value={RecurrenceExecutionMode.AUTOMATIC}>Automatic</option>
                              </CustomSelect>
                            </div>
                            <div>
                              <label className="block text-xs text-slate-300 mb-1">Missed Policy</label>
                              <CustomSelect
                                value={formMissedPolicy}
                                onChange={(e) => setFormMissedPolicy(e.target.value as RecurrenceMissedPolicy)}
                                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
                              >
                                <option value={RecurrenceMissedPolicy.REQUIRE_MANUAL_CONFIRMATION}>
                                  Require Confirmation
                                </option>
                                <option value={RecurrenceMissedPolicy.GENERATE_MISSED}>
                                  Auto-Generate Missed
                                </option>
                                <option value={RecurrenceMissedPolicy.SKIP_MISSED}>Skip Missed</option>
                              </CustomSelect>
                            </div>
                          </div>

                          <div>
                            <label className="block text-xs text-slate-300 mb-1">Ledger Description</label>
                            <input
                              type="text"
                              value={formDesc}
                              onChange={(e) => setFormDesc(e.target.value)}
                              placeholder="Optional description for generated transactions"
                              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white"
                            />
                          </div>

                            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                              <button
                                type="button"
                                onClick={() => {
                                  setShowModal(false);
                                  setEditingRuleId(null);
                                }}
                                className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="submit"
                                disabled={isSubmitting}
                                className="min-h-[40px] px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                              >
                                {isSubmitting ? 'Saving...' : editingRuleId ? 'Save Changes' : 'Create Rule'}
                              </button>
                            </div>
                          </form>
                        </div>
                      </div>
      )}

                      {/* Cancel Confirmation */}
                      {confirmCancelId && (
                        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/35 dark:bg-black/60 backdrop-blur-sm p-0 sm:p-4">
                          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 space-y-4">
                            <h3 className="text-base font-bold text-white">Cancel Recurring Rule?</h3>
                            <p className="text-xs text-slate-400">
                              Future occurrences will no longer be scheduled or executed. Previously posted
                              transactions remain intact in your ledger.
                            </p>
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setConfirmCancelId(null)}
                                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-300 hover:bg-slate-800"
                              >
                                Keep Active
                              </button>
                              <button
                                type="button"
                                onClick={handleCancelConfirm}
                                className="px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-bold"
                              >
                                Confirm Cancel
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                  </div>
                );
}

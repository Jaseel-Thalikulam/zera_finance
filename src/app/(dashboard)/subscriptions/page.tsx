'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Plus,
  RefreshCw,
  CreditCard,
  Pause,
  Play,
  XCircle,
  Calendar,
  AlertCircle,
} from 'lucide-react';
import {
  CategoryType,
  Currency,
  RecurrenceExecutionMode,
  RecurrenceFrequency,
  SubscriptionStatus,
} from '@/types/enums';
import { SubscriptionAnalyticsData, SubscriptionItem } from '@/types/recurring';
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

export default function SubscriptionsPage() {
  const [subscriptions, setSubscriptions] = useState<SubscriptionItem[]>([]);
  const [analytics, setAnalytics] = useState<SubscriptionAnalyticsData | null>(null);
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [showModal, setShowModal] = useState(false);
  const [name, setName] = useState('');
  const [merchantName, setMerchantName] = useState('');
  const [amount, setAmount] = useState('');
  const [frequency, setFrequency] = useState<RecurrenceFrequency>(RecurrenceFrequency.MONTHLY);
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [startDate, setStartDate] = useState('2026-11-01');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);

  const fetchAll = useCallback(async () => {
    try {
      const [subRes, accRes, catRes] = await Promise.all([
        fetch('/api/v1/subscriptions'),
        fetch('/api/v1/accounts'),
        fetch('/api/v1/categories'),
      ]);

      const [subJson, accJson, catJson] = await Promise.all([
        subRes.json(),
        accRes.json(),
        catRes.json(),
      ]);

      if (!subRes.ok || !subJson.success) {
        throw new Error(subJson?.error?.message || 'Failed to fetch subscriptions.');
      }

      setSubscriptions(subJson.data.subscriptions || []);
      setAnalytics(subJson.data.analytics || null);

      if (accRes.ok && accJson.success) {
        setAccounts((accJson.data.accounts || []).filter((a: AccountOption) => !a.isArchived));
      }
      if (catRes.ok && catJson.success) {
        setCategories(
          (catJson.data.categories || []).filter(
            (c: CategoryOption) => c.type === CategoryType.EXPENSE
          )
        );
      }
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load subscriptions.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      if (!cancelled) await fetchAll();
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
    setStartDate(new Date().toISOString().split('T')[0]);
    setAccountId(accounts[0]?._id || '');
    setCategoryId(categories[0]?._id || '');
    setFormError(null);
    setShowModal(true);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/v1/subscriptions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          merchantName,
          amount,
          billingFrequency: frequency,
          accountId,
          categoryId,
          startDate,
          executionMode: RecurrenceExecutionMode.AUTOMATIC,
          notes: notes || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || 'Failed to create subscription.');
      }
      setShowModal(false);
      setName('');
      setMerchantName('');
      setAmount('');
      setNotes('');
      await fetchAll();
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Failed to create subscription.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePauseResume = async (sub: SubscriptionItem) => {
    setBusyId(sub.id);
    const action = sub.status === SubscriptionStatus.PAUSED ? 'resume' : 'pause';
    try {
      const res = await fetch(`/api/v1/subscriptions/${sub.id}/${action}`, { method: 'POST' });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || `Failed to ${action} subscription.`);
      }
      await fetchAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to update subscription.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelConfirm = async () => {
    if (!confirmCancelId) return;
    setBusyId(confirmCancelId);
    try {
      const res = await fetch(`/api/v1/subscriptions/${confirmCancelId}`, { method: 'DELETE' });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || 'Failed to cancel subscription.');
      }
      setConfirmCancelId(null);
      await fetchAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to cancel subscription.');
    } finally {
      setBusyId(null);
    }
  };

  const primaryCurrency = analytics?.currency || Currency.INR;

  return (
    <div className="px-3.5 py-4 sm:p-6 lg:p-8 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:pb-8 max-w-7xl mx-auto w-full min-w-0 space-y-8">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-slate-800 pb-6">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
            Subscriptions & Commitments
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Monitor normalized monthly & annual subscription costs and upcoming renewals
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
            Add Subscription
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

      {/* Analytics Summary Cards */}
      {analytics && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Est. Monthly Cost
            </span>
            <p className="mt-2 text-2xl font-bold text-white font-mono">
              {MoneyUtil.format(analytics.monthlyRecurringTotal, primaryCurrency)}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">
              Normalized across {analytics.activeCount} active subscription(s)
            </p>
          </div>

          <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Est. Annual Commitment
            </span>
            <p className="mt-2 text-2xl font-bold text-sky-400 font-mono">
              {MoneyUtil.format(analytics.annualRecurringTotal, primaryCurrency)}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">
              Scheduled commitments (not actual ledger expenses)
            </p>
          </div>

          <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Upcoming Renewals (30d)
            </span>
              <p className="mt-2 text-2xl font-bold text-blue-600 dark:text-blue-400 font-mono">
                {analytics.upcomingRenewals.length}
              </p>
              <p className="mt-1 text-[11px] text-slate-400">
                {analytics.pausedCount} paused • {analytics.cancelledCount} cancelled
              </p>
          </div>
        </div>
      )}

      {/* Upcoming Renewals & Category Breakdown */}
      {analytics && (analytics.upcomingRenewals.length > 0 || analytics.byCategory.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-sky-400" />
              <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
                Upcoming Renewal Calendar
              </h2>
            </div>
            {analytics.upcomingRenewals.length === 0 ? (
              <p className="text-xs text-slate-400">No renewals in the next 30 days.</p>
            ) : (
              <div className="divide-y divide-slate-800/60 text-xs">
                {analytics.upcomingRenewals.map((r) => (
                  <div key={r.subscriptionId} className="py-2.5 flex items-center justify-between">
                    <div>
                      <p className="font-semibold text-white">{r.name}</p>
                      <p className="text-[11px] text-slate-400">
                        {r.merchantName} •{' '}
                        {r.daysUntilRenewal === 0 ? 'Due today' : `In ${r.daysUntilRenewal} day(s)`}
                      </p>
                    </div>
                    <span className="font-mono font-bold text-white">
                      {MoneyUtil.format(r.amount, r.currency)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
              Monthly Cost by Category
            </h2>
            {analytics.byCategory.length === 0 ? (
              <p className="text-xs text-slate-400">No active category commitments.</p>
            ) : (
              <div className="divide-y divide-slate-800/60 text-xs">
                {analytics.byCategory.map((c) => (
                  <div key={c.categoryId} className="py-2.5 flex items-center justify-between">
                    <div>
                      <p className="font-semibold text-white">{c.categoryName}</p>
                      <p className="text-[11px] text-slate-400">{c.count} subscription(s)</p>
                    </div>
                    <span className="font-mono font-semibold text-emerald-400">
                      {MoneyUtil.format(c.monthlyEquivalent, primaryCurrency)}/mo
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Subscriptions Grid */}
      {isLoading && subscriptions.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-pulse">
          {[...Array(2)].map((_, i) => (
            <div key={i} className="h-28 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800" />
          ))}
        </div>
      ) : subscriptions.length === 0 ? (
        <div className="p-12 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-blue-50 border border-blue-200 dark:bg-blue-500/15 dark:border-blue-500/30 flex items-center justify-center mx-auto">
              <CreditCard className="w-6 h-6 text-blue-600 dark:text-blue-400" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">No Subscriptions Tracked Yet</h2>
              <p className="text-xs text-slate-400 mt-1">
                Track streaming, cloud storage, gym, and software subscriptions in one place.
              </p>
            </div>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-blue-600 text-white text-xs font-bold"
            >
              <Plus className="w-4 h-4" />
              Add First Subscription
            </button>
          </div>
          ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {subscriptions.map((sub) => (
              <div
                key={sub.id}
                className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-lg space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-white">{sub.name}</h3>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">
                        {sub.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {sub.merchantName} • {sub.categoryName} • {sub.accountName}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-base font-bold text-white font-mono">
                      {MoneyUtil.format(sub.amount, sub.currency)}
                    </p>
                    <p className="text-[10px] text-slate-400">
                      ~{MoneyUtil.format(sub.monthlyEquivalent, sub.currency)}/mo
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs text-slate-400 pt-2 border-t border-slate-800/70">
                  <span>
                    {sub.billingFrequency}
                    {sub.nextBillingDate
                      ? ` • Next: ${new Date(sub.nextBillingDate).toLocaleDateString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                        timeZone: 'Asia/Kolkata',
                      })}`
                      : ''}
                  </span>

                  {sub.status !== SubscriptionStatus.CANCELLED && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busyId === sub.id}
                        onClick={() => handlePauseResume(sub)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px]"
                      >
                        {sub.status === SubscriptionStatus.PAUSED ? (
                          <>
                            <Play className="w-3 h-3 text-emerald-400" />
                            Resume
                          </>
                        ) : (
                          <>
                            <Pause className="w-3 h-3 text-amber-400" />
                            Pause
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmCancelId(sub.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-[11px]"
                      >
                        <XCircle className="w-3 h-3" />
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
      )}

          {/* Create Subscription Modal */}
          {showModal && (
            <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/35 dark:bg-black/60 backdrop-blur-sm p-0 sm:p-4">
              <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 space-y-4">
                <h2 className="text-lg font-bold text-white">Add Subscription</h2>
                {formError && (
                  <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                    {formError}
                  </div>
                )}
                <form onSubmit={handleCreate} className="space-y-3">
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">Subscription Name</label>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Netflix 4K Plan"
                      className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">Merchant / Service</label>
                    <input
                      type="text"
                      required
                      value={merchantName}
                      onChange={(e) => setMerchantName(e.target.value)}
                      placeholder="e.g. Netflix"
                      className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-slate-300 mb-1">Amount</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-300 mb-1">Billing Cycle</label>
                      <CustomSelect
                        value={frequency}
                        onChange={(e) => setFrequency(e.target.value as RecurrenceFrequency)}
                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
                      >
                        <option value={RecurrenceFrequency.MONTHLY}>Monthly</option>
                        <option value={RecurrenceFrequency.YEARLY}>Yearly</option>
                        <option value={RecurrenceFrequency.QUARTERLY}>Quarterly</option>
                        <option value={RecurrenceFrequency.WEEKLY}>Weekly</option>
                      </CustomSelect>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-slate-300 mb-1">Payment Account</label>
                      <CustomSelect
                        required
                        value={accountId}
                        onChange={(e) => setAccountId(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
                      >
                        {accounts.map((a) => (
                          <option key={a._id} value={a._id}>
                            {a.name}
                          </option>
                        ))}
                      </CustomSelect>
                    </div>
                    <div>
                      <label className="block text-xs text-slate-300 mb-1">Expense Category</label>
                      <CustomSelect
                        required
                        value={categoryId}
                        onChange={(e) => setCategoryId(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
                      >
                        {categories.map((c) => (
                          <option key={c._id} value={c._id}>
                            {c.name}
                          </option>
                        ))}
                      </CustomSelect>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">Start Date</label>
                    <input
                      type="date"
                      required
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                  <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
                    <button
                      type="button"
                      onClick={() => setShowModal(false)}
                      className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-300 hover:bg-slate-800"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={isSubmitting}
                      className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-50"
                    >
                      {isSubmitting ? 'Saving...' : 'Add Subscription'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* Cancel Subscription Confirmation */}
          {confirmCancelId && (
            <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/35 dark:bg-black/60 backdrop-blur-sm p-0 sm:p-4">
              <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 space-y-4">
                <h3 className="text-base font-bold text-white">Cancel Subscription?</h3>
                <p className="text-xs text-slate-400">
                  This will stop future automated billing for this subscription while preserving all
                  historical transactions.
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

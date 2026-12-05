'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Plus,
  RefreshCw,
  Landmark,
  AlertCircle,
  CheckCircle2,
  RotateCcw,
  Archive,
  TrendingDown,
  Zap,
} from 'lucide-react';
import {
  Currency,
  InterestCalculationMethod,
  LoanInstallmentStatus,
  LoanRepaymentStatus,
  LoanStatus,
  LoanType,
  PrepaymentStrategy,
  RecurrenceExecutionMode,
  RecurrenceFrequency,
} from '@/types/enums';
import {
  LoanDetailSummary,
  LoanItem,
  LoanPortfolioAnalytics,
} from '@/types/loan';
import { MoneyUtil } from '@/lib/utils/money';
import { CustomSelect } from '@/components/ui/CustomSelect';

interface AccountOption {
  _id: string;
  name: string;
  currency: Currency;
  isArchived?: boolean;
}

const LOAN_TYPE_LABELS: Record<LoanType, string> = {
  [LoanType.HOME]: 'Home Loan',
  [LoanType.VEHICLE]: 'Vehicle Loan',
  [LoanType.PERSONAL]: 'Personal Loan',
  [LoanType.EDUCATION]: 'Education Loan',
  [LoanType.GOLD]: 'Gold Loan',
  [LoanType.BUSINESS]: 'Business Loan',
  [LoanType.OTHER_SECURED]: 'Other Secured',
  [LoanType.OTHER_UNSECURED]: 'Other Unsecured',
};

export default function LoansPage() {
  const [loans, setLoans] = useState<LoanItem[]>([]);
  const [analytics, setAnalytics] = useState<LoanPortfolioAnalytics | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<LoanDetailSummary | null>(null);
  const [accounts, setAccounts] = useState<AccountOption[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  // Create Loan Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [name, setName] = useState('');
  const [lenderName, setLenderName] = useState('');
  const [loanType, setLoanType] = useState<LoanType>(LoanType.HOME);
  const [principal, setPrincipal] = useState('');
  const [rate, setRate] = useState('8.5');
  const [interestMethod, setInterestMethod] = useState<InterestCalculationMethod>(
    InterestCalculationMethod.REDUCING_BALANCE
  );
  const [tenure, setTenure] = useState('12');
  const [frequency, setFrequency] = useState<RecurrenceFrequency>(RecurrenceFrequency.MONTHLY);
  const [startDate, setStartDate] = useState('2026-11-01');
  const [firstPaymentDate, setFirstPaymentDate] = useState('2026-12-01');
  const [paymentAccountId, setPaymentAccountId] = useState('');
  const [autoRecurring, setAutoRecurring] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Prepayment Modal
  const [showPrepayModal, setShowPrepayModal] = useState(false);
  const [prepayAmount, setPrepayAmount] = useState('');
  const [prepayStrategy, setPrepayStrategy] = useState<PrepaymentStrategy>(
    PrepaymentStrategy.REDUCE_TENURE
  );

  // Archive Confirmation
  const [confirmArchiveId, setConfirmArchiveId] = useState<string | null>(null);

  const loadLoanDetail = useCallback(async (loanId: string) => {
    try {
      const res = await fetch(`/api/v1/loans/${loanId}`);
      const json = await res.json();
      if (res.ok && json.success) {
        setSelectedDetail(json.data);
      }
    } catch {
      // ignore transient
    }
  }, []);

  const fetchAll = useCallback(
    async (preferredLoanId?: string) => {
      try {
        const [loansRes, accRes] = await Promise.all([
          fetch('/api/v1/loans'),
          fetch('/api/v1/accounts'),
        ]);
        const [loansJson, accJson] = await Promise.all([loansRes.json(), accRes.json()]);

        if (!loansRes.ok || !loansJson.success) {
          throw new Error(loansJson?.error?.message || 'Failed to load loans.');
        }

        const list: LoanItem[] = loansJson.data.loans || [];
        setLoans(list);
        setAnalytics(loansJson.data.analytics || null);

        if (accRes.ok && accJson.success) {
          setAccounts((accJson.data.accounts || []).filter((a: AccountOption) => !a.isArchived));
        }

        if (list.length > 0) {
          const targetId =
            preferredLoanId && list.some((l) => l.id === preferredLoanId)
              ? preferredLoanId
              : list[0].id;
          await loadLoanDetail(targetId);
        } else {
          setSelectedDetail(null);
        }
        setError(null);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Failed to load loans.');
      } finally {
        setIsLoading(false);
      }
    },
    [loadLoanDetail]
  );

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
    fetchAll(selectedDetail?.loan.id);
  };

  const openCreateModal = () => {
    const today = new Date().toISOString().split('T')[0];
    setStartDate(today);
    setFirstPaymentDate(today);
    setPaymentAccountId(accounts[0]?._id || '');
    setFormError(null);
    setShowCreateModal(true);
  };

  const handleCreateLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setBusyAction(true);
    try {
      const res = await fetch('/api/v1/loans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          lenderName,
          loanType,
          originalPrincipal: principal,
          annualInterestRate: rate,
          interestMethod,
          tenureInstallments: Number(tenure),
          paymentFrequency: frequency,
          startDate,
          firstPaymentDate,
          paymentAccountId,
          autoCreateRecurring: autoRecurring,
          recurringExecutionMode: RecurrenceExecutionMode.MANUAL,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || 'Failed to create loan.');
      }
      setShowCreateModal(false);
      setName('');
      setLenderName('');
      setPrincipal('');
      await fetchAll(json.data.loan.id);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Failed to create loan.');
    } finally {
      setBusyAction(false);
    }
  };

  const handlePayEmi = async (isClosure = false) => {
    if (!selectedDetail) return;
    setBusyAction(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/loans/${selectedDetail.loan.id}/payments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isClosure }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || 'Payment failed.');
      }
      await fetchAll(selectedDetail.loan.id);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Payment failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const handlePrepayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDetail) return;
    setBusyAction(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/loans/${selectedDetail.loan.id}/prepayment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: prepayAmount,
          strategy: prepayStrategy,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || 'Prepayment failed.');
      }
      setShowPrepayModal(false);
      setPrepayAmount('');
      await fetchAll(selectedDetail.loan.id);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Prepayment failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleReverseRepayment = async (repaymentId: string) => {
    if (!selectedDetail) return;
    setBusyAction(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/v1/loans/${selectedDetail.loan.id}/payments/${repaymentId}/reverse`,
        { method: 'POST' }
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || 'Reversal failed.');
      }
      await fetchAll(selectedDetail.loan.id);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Reversal failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleArchiveConfirm = async () => {
    if (!confirmArchiveId) return;
    setBusyAction(true);
    try {
      const res = await fetch(`/api/v1/loans/${confirmArchiveId}`, { method: 'DELETE' });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || 'Archive failed.');
      }
      setConfirmArchiveId(null);
      await fetchAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Archive failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const primaryCurrency = analytics?.currency || Currency.INR;

  return (
    <div className="px-3.5 py-4 sm:p-6 lg:p-8 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:pb-8 max-w-7xl mx-auto w-full min-w-0 space-y-8">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-slate-800 pb-6">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
            Loans, EMIs & Liabilities
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Track principal repayment, interest expenses, amortization schedules, and prepayments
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
            Add Loan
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

      {/* Portfolio Overview Cards */}
      {analytics && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Outstanding Principal
            </span>
            <p className="mt-2 text-2xl font-bold text-white font-mono">
              {MoneyUtil.format(analytics.totalOutstandingPrincipal, primaryCurrency)}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">
              Repaid: {MoneyUtil.format(analytics.totalPrincipalRepaid, primaryCurrency)}
            </p>
          </div>

          <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Monthly EMI Commitments
            </span>
            <p className="mt-2 text-2xl font-bold text-amber-300 font-mono">
              {MoneyUtil.format(analytics.totalMonthlyEmiCommitments, primaryCurrency)}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">
              Across {analytics.activeLoanCount} active loan(s)
            </p>
          </div>

          <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Total Interest Paid
            </span>
            <p className="mt-2 text-2xl font-bold text-rose-300 font-mono">
              {MoneyUtil.format(analytics.totalInterestPaid, primaryCurrency)}
            </p>
            <p className="mt-1 text-[11px] text-slate-400">
              Remaining sched: {MoneyUtil.format(analytics.totalRemainingScheduledInterest, primaryCurrency)}
            </p>
          </div>

          <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Upcoming / Overdue EMIs
            </span>
            <p className="mt-2 text-2xl font-bold text-white font-mono">
              {analytics.upcomingEmis.length}
            </p>
            <p className="mt-1 text-[11px] text-rose-400">
              Overdue: {MoneyUtil.format(analytics.overdueEmiAmount, primaryCurrency)}
            </p>
          </div>
        </div>
      )}

      {/* Loan List & Empty State */}
      {isLoading && loans.length === 0 ? (
        <div className="h-36 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 animate-pulse" />
      ) : loans.length === 0 ? (
        <div className="p-12 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center mx-auto">
            <Landmark className="w-6 h-6 text-amber-400" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-white">No Loans Tracked Yet</h2>
            <p className="text-xs text-slate-400 mt-1">
              Add your home, auto, personal, or education loan to generate an amortization schedule.
            </p>
          </div>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-blue-600 text-white text-xs font-bold"
          >
            <Plus className="w-4 h-4" />
            Add First Loan
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {loans.map((l) => {
            const isSelected = selectedDetail?.loan.id === l.id;
            return (
              <div
                key={l.id}
                onClick={() => loadLoanDetail(l.id)}
                className={`p-5 rounded-2xl border cursor-pointer transition-all space-y-3 ${isSelected
                    ? 'bg-blue-50 border-blue-500/50 dark:bg-blue-500/10 dark:border-blue-500/40'
                    : 'bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-800 hover:border-slate-700'
                  }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-white">{l.name}</h3>
                    <p className="text-xs text-slate-400">
                      {l.lenderName} • {LOAN_TYPE_LABELS[l.loanType]}
                    </p>
                  </div>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">
                    {l.status}
                  </span>
                </div>

                <div className="flex items-baseline justify-between text-xs">
                  <span className="text-slate-400">Outstanding</span>
                  <span className="text-base font-bold text-white font-mono">
                    {MoneyUtil.format(l.outstandingPrincipal, l.currency)}
                  </span>
                </div>

                <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 rounded-full"
                    style={{ width: `${Math.min(100, l.repaymentProgressPercentage)}%` }}
                  />
                </div>

                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span>
                    EMI: {MoneyUtil.format(l.emiAmount, l.currency)} @ {l.annualInterestRate}%
                  </span>
                  <span>{l.repaymentProgressPercentage}% paid</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Selected Loan Details & Amortization Schedule */}
      {selectedDetail && (
        <div className="space-y-6 p-6 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-800 pb-4">
            <div>
              <h2 className="text-lg font-bold text-white">{selectedDetail.loan.name}</h2>
              <p className="text-xs text-slate-400">
                {selectedDetail.loan.lenderName} • {selectedDetail.loan.remainingInstallments} of{' '}
                {selectedDetail.loan.tenureInstallments} installments remaining • Est. Interest Saved:{' '}
                <span className="text-emerald-400 font-semibold">
                  {MoneyUtil.format(
                    selectedDetail.estimatedInterestSaved,
                    selectedDetail.loan.currency
                  )}
                </span>
              </p>
            </div>

            {selectedDetail.loan.status !== LoanStatus.PAID_OFF &&
              selectedDetail.loan.status !== LoanStatus.ARCHIVED && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => handlePayEmi(false)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Pay Next EMI
                  </button>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => setShowPrepayModal(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-500/15 border border-sky-500/30 text-sky-300 text-xs font-semibold hover:bg-sky-500/25"
                  >
                    <TrendingDown className="w-3.5 h-3.5" />
                    Prepay Principal
                  </button>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => handlePayEmi(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs font-semibold hover:bg-amber-500/25"
                  >
                    <Zap className="w-3.5 h-3.5" />
                    Close Loan
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmArchiveId(selectedDetail.loan.id)}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs font-semibold"
                  >
                    <Archive className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
          </div>

          {/* Amortization Schedule */}
          <div className="space-y-3">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
              Amortization Schedule
            </h3>
            {/* Mobile Installment Cards */}
            <div className="md:hidden space-y-2 max-h-80 overflow-y-auto pr-1">
              {selectedDetail.installments.map((inst) => (
                <div
                  key={inst.id}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white">
                      #{inst.installmentNumber} ·{' '}
                      {new Date(inst.dueDate).toLocaleDateString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                        timeZone: 'Asia/Kolkata',
                      })}
                    </span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${inst.status === LoanInstallmentStatus.PAID
                        ? 'bg-emerald-500/15 text-emerald-400'
                        : inst.status === LoanInstallmentStatus.OVERDUE
                          ? 'bg-rose-500/15 text-rose-400'
                          : 'bg-slate-800 text-slate-300'
                        }`}
                    >
                      {inst.status}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-1.5 border-t border-slate-800/70">
                    <div>
                      <span className="block text-[10px] text-slate-400">EMI</span>
                      <span className="font-mono font-semibold text-white">
                        {MoneyUtil.format(inst.emiAmount, selectedDetail.loan.currency)}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] text-slate-400">Principal / Int</span>
                      <span className="font-mono text-emerald-400">
                        {MoneyUtil.format(inst.principalComponent, selectedDetail.loan.currency)}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="block text-[10px] text-slate-400">Closing</span>
                      <span className="font-mono text-slate-300">
                        {MoneyUtil.format(inst.closingPrincipal, selectedDetail.loan.currency)}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <div className="hidden md:block overflow-x-auto max-h-80 overflow-y-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 bg-white dark:bg-[#111827] border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-400 uppercase">
                  <tr>
                    <th className="py-2 pr-3">#</th>
                    <th className="py-2 px-3">Due Date</th>
                    <th className="py-2 px-3 text-right">Opening</th>
                    <th className="py-2 px-3 text-right">EMI</th>
                    <th className="py-2 px-3 text-right">Principal</th>
                    <th className="py-2 px-3 text-right">Interest</th>
                    <th className="py-2 px-3 text-right">Closing</th>
                    <th className="py-2 pl-3 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {selectedDetail.installments.map((inst) => (
                    <tr key={inst.id} className="hover:bg-slate-800/30">
                      <td className="py-2.5 pr-3 font-mono text-slate-300">
                        {inst.installmentNumber}
                      </td>
                      <td className="py-2.5 px-3 text-slate-300">
                        {new Date(inst.dueDate).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                          timeZone: 'Asia/Kolkata',
                        })}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-400">
                        {MoneyUtil.format(inst.openingPrincipal, selectedDetail.loan.currency)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-white font-semibold">
                        {MoneyUtil.format(inst.emiAmount, selectedDetail.loan.currency)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-emerald-400">
                        {MoneyUtil.format(inst.principalComponent, selectedDetail.loan.currency)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-rose-300">
                        {MoneyUtil.format(inst.interestComponent, selectedDetail.loan.currency)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-300">
                        {MoneyUtil.format(inst.closingPrincipal, selectedDetail.loan.currency)}
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${inst.status === LoanInstallmentStatus.PAID
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : inst.status === LoanInstallmentStatus.OVERDUE
                              ? 'bg-rose-500/15 text-rose-400'
                              : 'bg-slate-800 text-slate-300'
                            }`}
                        >
                          {inst.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Repayment History */}
          {selectedDetail.repayments.length > 0 && (
            <div className="space-y-3 pt-4 border-t border-slate-800">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
                Repayment History
              </h3>
              <div className="divide-y divide-slate-800/60 text-xs">
                {selectedDetail.repayments.map((rep) => (
                  <div key={rep.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div>
                      <span className="font-semibold text-white">{rep.paymentType}</span>
                      <span className="ml-2 text-slate-400">
                        {new Date(rep.paymentDate).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                          timeZone: 'Asia/Kolkata',
                        })}
                      </span>
                      <span className="ml-2 text-[11px] text-slate-400">
                        (Prin: {MoneyUtil.format(rep.principalComponent, selectedDetail.loan.currency)}{' '}
                        • Int: {MoneyUtil.format(rep.interestComponent, selectedDetail.loan.currency)})
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono font-bold text-white">
                        {MoneyUtil.format(rep.totalAmount, selectedDetail.loan.currency)}
                      </span>
                      {rep.status === LoanRepaymentStatus.COMPLETED ? (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => handleReverseRepayment(rep.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px]"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Reverse
                        </button>
                      ) : (
                        <span className="text-[10px] text-rose-400 font-semibold">REVERSED</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Create Loan Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/35 dark:bg-black/60 backdrop-blur-sm p-0 sm:p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <h2 className="text-lg font-bold text-white">Add New Loan</h2>
            {formError && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
                {formError}
              </div>
            )}
            <form onSubmit={handleCreateLoan} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Loan Name</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Home Loan"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Lender</label>
                  <input
                    type="text"
                    required
                    value={lenderName}
                    onChange={(e) => setLenderName(e.target.value)}
                    placeholder="e.g. HDFC Ltd"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Loan Type</label>
                  <CustomSelect
                    value={loanType}
                    onChange={(e) => setLoanType(e.target.value as LoanType)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
                  >
                    {Object.values(LoanType).map((t) => (
                      <option key={t} value={t}>
                        {LOAN_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </CustomSelect>
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Interest Method</label>
                  <CustomSelect
                    value={interestMethod}
                    onChange={(e) =>
                      setInterestMethod(e.target.value as InterestCalculationMethod)
                    }
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
                  >
                    <option value={InterestCalculationMethod.REDUCING_BALANCE}>
                      Reducing Balance
                    </option>
                    <option value={InterestCalculationMethod.FIXED_RATE}>Fixed Rate</option>
                  </CustomSelect>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Principal</label>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    required
                    value={principal}
                    onChange={(e) => setPrincipal(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Rate (% p.a.)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={rate}
                    onChange={(e) => setRate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Tenure (EMIs)</label>
                  <input
                    type="number"
                    min="1"
                    max="600"
                    required
                    value={tenure}
                    onChange={(e) => setTenure(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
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
                <div>
                  <label className="block text-xs text-slate-300 mb-1">First EMI Date</label>
                  <input
                    type="date"
                    required
                    value={firstPaymentDate}
                    onChange={(e) => setFirstPaymentDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Payment Account</label>
                  <CustomSelect
                    required
                    value={paymentAccountId}
                    onChange={(e) => setPaymentAccountId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
                  >
                    {accounts.map((a) => (
                      <option key={a._id} value={a._id}>
                        {a.name} ({a.currency})
                      </option>
                    ))}
                  </CustomSelect>
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Frequency</label>
                  <CustomSelect
                    value={frequency}
                    onChange={(e) => setFrequency(e.target.value as RecurrenceFrequency)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
                  >
                    <option value={RecurrenceFrequency.MONTHLY}>Monthly</option>
                    <option value={RecurrenceFrequency.QUARTERLY}>Quarterly</option>
                    <option value={RecurrenceFrequency.BIWEEKLY}>Biweekly</option>
                    <option value={RecurrenceFrequency.WEEKLY}>Weekly</option>
                  </CustomSelect>
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={autoRecurring}
                  onChange={(e) => setAutoRecurring(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-blue-600"
                />
                Link recurring EMI schedule (Manual Confirmation mode)
              </label>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyAction}
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-50"
                >
                  {busyAction ? 'Creating...' : 'Create Loan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Prepayment Modal */}
      {showPrepayModal && selectedDetail && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/35 dark:bg-black/60 backdrop-blur-sm p-0 sm:p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <h2 className="text-lg font-bold text-white">Additional Principal Prepayment</h2>
            <form onSubmit={handlePrepayment} className="space-y-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  Prepayment Amount (Max:{' '}
                  {MoneyUtil.format(
                    selectedDetail.loan.outstandingPrincipal,
                    selectedDetail.loan.currency
                  )}
                  )
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="1"
                  required
                  value={prepayAmount}
                  onChange={(e) => setPrepayAmount(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Recalculation Strategy</label>
                <CustomSelect
                  value={prepayStrategy}
                  onChange={(e) => setPrepayStrategy(e.target.value as PrepaymentStrategy)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
                >
                  <option value={PrepaymentStrategy.REDUCE_TENURE}>
                    Reduce Loan Tenure (keep EMI same)
                  </option>
                  <option value={PrepaymentStrategy.REDUCE_EMI}>
                    Reduce Future EMI (keep tenure same)
                  </option>
                </CustomSelect>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowPrepayModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyAction}
                  className="px-5 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold"
                >
                  Apply Prepayment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Archive Confirmation */}
      {confirmArchiveId && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/35 dark:bg-black/60 backdrop-blur-sm p-0 sm:p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <h3 className="text-base font-bold text-white">Archive Loan?</h3>
            <p className="text-xs text-slate-400">
              Archiving hides this loan from active tracking while preserving all historical
              repayment records and ledger transactions.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmArchiveId(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleArchiveConfirm}
                className="px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-bold"
              >
                Archive Loan
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

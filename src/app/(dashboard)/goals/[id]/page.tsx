'use client';

import React, { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowLeft,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  RefreshCw,
  AlertCircle,
  Wallet,
  RotateCcw,
  Link2,
  History,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import {
  Currency,
  GoalContributionStatus,
  GoalContributionType,
  GoalHealthStatus,
  GoalStatus,
} from '@/types/enums';
import { GoalContributionItem, GoalDetailData } from '@/types/goal';
import { MoneyUtil } from '@/lib/utils/money';
import { CustomSelect } from '@/components/ui/CustomSelect';

const emptySubscribe = () => () => { };

function getHealthBadge(status: GoalHealthStatus): { label: string; className: string } {
  switch (status) {
    case GoalHealthStatus.ACHIEVED:
      return {
        label: 'Achieved',
        className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
      };
    case GoalHealthStatus.ON_TRACK:
      return {
        label: 'On Track',
        className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
      };
    case GoalHealthStatus.AT_RISK:
      return {
        label: 'At Risk',
        className: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
      };
    case GoalHealthStatus.BEHIND:
    default:
      return {
        label: 'Behind',
        className: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
      };
  }
}

function ProgressTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{
    value?: number;
    payload?: { date?: string; currency?: Currency; deltaAmount?: string };
  }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0];
  const currency = item.payload?.currency ?? Currency.INR;

  return (
    <div className="p-3 rounded-xl bg-white/95 dark:bg-slate-950/95 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-xs shadow-xl space-y-1">
      <p className="font-semibold text-white">{item.payload?.date}</p>
      <p className="text-emerald-400 font-mono">
        Effective Total: {MoneyUtil.format(String(item.value ?? 0), currency)}
      </p>
      {item.payload?.deltaAmount && (
        <p className="text-slate-300 font-mono">
          Entry Delta: {MoneyUtil.format(item.payload.deltaAmount, currency)}
        </p>
      )}
    </div>
  );
}

export default function GoalDetailPage() {
  const params = useParams<{ id: string }>();
  const goalId = params?.id;
  const isMounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const [detail, setDetail] = useState<GoalDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Contribution / withdrawal form
  const [amount, setAmount] = useState('');
  const [contributionType, setContributionType] = useState<GoalContributionType>(
    GoalContributionType.CASH
  );
  const [selectedSourceKey, setSelectedSourceKey] = useState<string>('MANUAL');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [reversingId, setReversingId] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    if (!goalId) return;
    try {
      const res = await fetch(`/api/v1/goals/${goalId}`, { cache: 'no-store' });
      const json = await res.json();
      setError(null);
      if (!res.ok || !json.success || !json.data?.detail) {
        throw new Error(json.error || 'Failed to load goal details');
      }
      setDetail(json.data.detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load goal details');
    } finally {
      setLoading(false);
    }
  }, [goalId]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) return loadDetail();
      return undefined;
    });
    return () => {
      cancelled = true;
    };
  }, [loadDetail]);

  const handleRecordContribution = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goalId || !detail) return;
    setSubmitting(true);
    setError(null);

    try {
      const payload: Record<string, unknown> = {
        amount: amount.trim(),
        contributionType,
        notes: notes.trim() || undefined,
        idempotencyKey: `goal_${goalId}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      };

      if (selectedSourceKey !== 'MANUAL') {
        const [sourceType, sourceId] = selectedSourceKey.split(':');
        payload.sourceType = sourceType;
        payload.sourceId = sourceId;
      }

      const res = await fetch(`/api/v1/goals/${goalId}/contributions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Failed to record contribution');
      }

      setAmount('');
      setNotes('');
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record contribution');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReverse = async (contrib: GoalContributionItem) => {
    if (!goalId) return;
    setReversingId(contrib.id);
    setError(null);
    try {
      const res = await fetch(`/api/v1/goals/${goalId}/contributions/${contrib.id}/reverse`, {
        method: 'POST',
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Failed to reverse contribution');
      }
      if (json.data?.detail) {
        setDetail(json.data.detail);
      } else {
        await loadDetail();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reverse contribution');
    } finally {
      setReversingId(null);
    }
  };

  const chartData = useMemo(() => {
    if (!detail) return [];
    return detail.progressHistory.map((pt) => ({
      date: pt.date,
      effectiveAmount: Number(pt.cumulativeEffectiveAmount),
      deltaAmount: pt.deltaAmount,
      currency: detail.goal.currency,
    }));
  }, [detail]);

  if (loading && !detail) {
    return (
      <div className="space-y-6">
        <div className="h-12 w-64 rounded-xl bg-white dark:bg-[#111827] animate-pulse" />
        <div className="h-44 rounded-2xl bg-white dark:bg-[#111827] animate-pulse" />
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="space-y-4">
        <Link
          href="/goals"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-400 hover:text-cyan-300"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Goals
        </Link>
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-300">
          {error || 'Financial goal not found.'}
        </div>
      </div>
    );
  }

  const { goal, contributions, linkedSources } = detail;
  const badge = getHealthBadge(goal.healthStatus);
  const isArchived = goal.status === GoalStatus.ARCHIVED;

  return (
    <div className="px-3.5 py-4 sm:p-6 lg:p-8 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:pb-8 max-w-7xl mx-auto w-full min-w-0 w-full space-y-8 pb-12">
      {/* Top Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1">
          <Link
            href="/goals"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-400 hover:text-cyan-300"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Goals &amp; Planner
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold text-white">{goal.name}</h1>
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-xs font-semibold ${badge.className}`}
            >
              {goal.healthStatus === GoalHealthStatus.ACHIEVED ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : goal.healthStatus === GoalHealthStatus.BEHIND ||
                goal.healthStatus === GoalHealthStatus.AT_RISK ? (
                <AlertTriangle className="w-3.5 h-3.5" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              {badge.label}
            </span>
          </div>
          {goal.description && <p className="text-sm text-slate-400">{goal.description}</p>}
        </div>

        <button
          type="button"
          onClick={() => void loadDetail()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-800 w-fit"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center gap-3 text-sm text-rose-300">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Authoritative Metrics */}
      <div className="p-6 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-5">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
          <div>
            <span className="text-slate-400">Funded Amount</span>
            <p className="mt-1 text-xl font-bold text-emerald-400 font-mono">
              {MoneyUtil.format(goal.effectiveCurrentAmount, goal.currency)}
            </p>
            <p className="text-[11px] text-slate-400">
              Manual {MoneyUtil.format(goal.manualAmount, goal.currency)} + Linked{' '}
              {MoneyUtil.format(goal.linkedValue, goal.currency)}
            </p>
          </div>
          <div>
            <span className="text-slate-400">Target Amount</span>
            <p className="mt-1 text-xl font-bold text-white font-mono">
              {MoneyUtil.format(goal.targetAmount, goal.currency)}
            </p>
            <p className="text-[11px] text-slate-400">
              Inflation-adj: {MoneyUtil.format(goal.inflationAdjustedTarget, goal.currency)}
            </p>
          </div>
          <div>
            <span className="text-slate-400">Remaining Amount</span>
            <p className="mt-1 text-xl font-bold text-cyan-300 font-mono">
              {MoneyUtil.format(goal.remainingAmount, goal.currency)}
            </p>
            <p className="text-[11px] text-slate-400">
              Target Date: {goal.targetDate.slice(0, 10)} ({goal.monthsRemaining}m)
            </p>
          </div>
          <div>
            <span className="text-slate-400">Required / Planned Monthly</span>
            <p className="mt-1 text-xl font-bold text-white font-mono">
              {MoneyUtil.format(goal.requiredMonthlyContribution, goal.currency)}
            </p>
            <p className="text-[11px] text-slate-400">
              Planned: {MoneyUtil.format(goal.monthlyContributionTarget, goal.currency)}/mo
              {goal.estimatedCompletionDate
                ? ` · Est: ${goal.estimatedCompletionDate.slice(0, 10)}`
                : ''}
            </p>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between text-xs text-slate-300">
            <span>Progress</span>
            <span className="font-mono font-semibold">{goal.progressPercentage.toFixed(1)}%</span>
          </div>
          <div className="w-full h-3 rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full rounded-full bg-blue-600 transition-all"
              style={{ width: `${Math.min(100, goal.progressPercentage)}%` }}
            />
          </div>
        </div>
      </div>

      {/* Progress Chart + Linked Sources */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-4">
          <h2 className="text-base font-semibold text-white">Historical Progress</h2>
          {isMounted && chartData.length > 0 ? (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData}>
                  <defs>
                    <linearGradient id="goalProgGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10B981" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#10B981" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                  <XAxis dataKey="date" stroke="#64748B" fontSize={11} />
                  <YAxis stroke="#64748B" fontSize={11} width={72} />
                  <Tooltip content={<ProgressTooltip />} />
                  <Area
                    type="monotone"
                    dataKey="effectiveAmount"
                    stroke="#10B981"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#goalProgGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-48 flex items-center justify-center text-xs text-slate-400 border border-dashed border-slate-800 rounded-xl">
              Record contributions to visualize historical goal progress.
            </div>
          )}
        </div>

        <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex items-center gap-2">
            <Link2 className="w-4 h-4 text-cyan-400" />
            <h2 className="text-base font-semibold text-white">Linked Funding Sources</h2>
          </div>

          {linkedSources.length === 0 ? (
            <p className="text-xs text-slate-400">
              No external accounts, investment holdings, or tracked assets linked to this goal.
            </p>
          ) : (
            <div className="space-y-2.5">
              {linkedSources.map((src) => (
                <div
                  key={`${src.sourceType}:${src.id}`}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <p className="font-semibold text-white">{src.name}</p>
                    <p className="text-[11px] text-slate-400">{src.sourceType}</p>
                  </div>
                  <span className="font-mono font-semibold text-emerald-400">
                    {MoneyUtil.format(src.currentValue, src.currency)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Record Contribution / Withdrawal + History */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex items-center gap-2">
            <Wallet className="w-4 h-4 text-emerald-400" />
            <h2 className="text-base font-semibold text-white">Record Entry</h2>
          </div>

          {isArchived ? (
            <p className="text-xs text-slate-400">
              This goal is archived. Historical contributions are preserved below.
            </p>
          ) : (
            <form onSubmit={handleRecordContribution} className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-300 font-medium mb-1">Entry Type</label>
                <CustomSelect
                  value={contributionType}
                  onChange={(e) =>
                    setContributionType(e.target.value as GoalContributionType)
                  }
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
                >
                  {Object.values(GoalContributionType).map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </CustomSelect>
              </div>

              <div>
                <label className="block text-slate-300 font-medium mb-1">
                  Amount ({goal.currency})
                </label>
                <input
                  required
                  type="text"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="10000"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono"
                />
              </div>

              <div>
                <label className="block text-slate-300 font-medium mb-1">Source Reference</label>
                <CustomSelect
                  value={selectedSourceKey}
                  onChange={(e) => setSelectedSourceKey(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
                >
                  <option value="MANUAL">Manual Allocation</option>
                  {linkedSources.map((src) => (
                    <option key={`${src.sourceType}:${src.id}`} value={`${src.sourceType}:${src.id}`}>
                      {src.name} ({src.sourceType})
                    </option>
                  ))}
                </CustomSelect>
              </div>

              <div>
                <label className="block text-slate-300 font-medium mb-1">Notes</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Monthly savings allocation"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold disabled:opacity-50"
              >
                {submitting ? 'Recording...' : 'Submit Entry'}
              </button>
            </form>
          )}
        </div>

        <div className="lg:col-span-2 p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-cyan-400" />
            <h2 className="text-base font-semibold text-white">Contribution Ledger History</h2>
          </div>

          {contributions.length === 0 ? (
            <p className="text-xs text-slate-400">No contributions recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-2 pr-3">Date</th>
                    <th className="py-2 pr-3">Type</th>
                    <th className="py-2 pr-3">Source</th>
                    <th className="py-2 pr-3">Amount</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {contributions.map((c) => {
                    const amtNum = Number(c.amount);
                    const canReverse =
                      !c.isReversal && c.status === GoalContributionStatus.POSTED && !isArchived;
                    return (
                      <tr key={c.id} className="text-slate-200">
                        <td className="py-2.5 pr-3 font-mono">{c.contributionDate.slice(0, 10)}</td>
                        <td className="py-2.5 pr-3">
                          <span className="px-2 py-0.5 rounded bg-slate-800 text-[11px]">
                            {c.isReversal ? 'REVERSAL' : c.contributionType}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 text-slate-400">
                          {c.sourceLabel || c.sourceType}
                        </td>
                        <td
                          className={`py-2.5 pr-3 font-mono font-semibold ${amtNum >= 0 ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                        >
                          {MoneyUtil.format(c.amount, c.currency)}
                        </td>
                        <td className="py-2.5 pr-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] ${c.status === GoalContributionStatus.REVERSED
                              ? 'bg-amber-500/15 text-amber-300'
                              : 'bg-emerald-500/15 text-emerald-300'
                              }`}
                          >
                            {c.status}
                          </span>
                        </td>
                        <td className="py-2.5 text-right">
                          {canReverse && (
                            <button
                              type="button"
                              disabled={reversingId === c.id}
                              onClick={() => void handleReverse(c)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-rose-500/20 text-slate-300 hover:text-rose-300 disabled:opacity-50"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Reverse
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

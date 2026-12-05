'use client';

import React, { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import {
  Compass,
  Plus,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Wallet,
  TrendingUp,
  Archive,
  Edit3,
  SlidersHorizontal,
  Info,
  X,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import {
  AccountType,
  Currency,
  GoalHealthStatus,
  GoalPriority,
  GoalStatus,
  GoalType,
} from '@/types/enums';
import {
  FinancialGoalItem,
  GoalsOverviewSummary,
  WealthProjectionData,
} from '@/types/goal';
import { MoneyUtil } from '@/lib/utils/money';
import { CustomSelect } from '@/components/ui/CustomSelect';

interface AccountOption {
  _id: string;
  name: string;
  accountType: AccountType;
  currency: Currency;
  currentBalance?: string;
  isArchived?: boolean;
}

interface HoldingOption {
  id: string;
  name: string;
  currency: Currency;
  currentValue: string;
  isArchived?: boolean;
}

interface AssetOption {
  id: string;
  name: string;
  currency: Currency;
  currentEstimatedValue: string;
  isArchived?: boolean;
}

interface GoalFormState {
  name: string;
  description: string;
  goalType: GoalType;
  targetAmount: string;
  currency: Currency;
  targetDate: string;
  priority: GoalPriority;
  expectedAnnualReturnRate: string;
  inflationRate: string;
  monthlyContributionTarget: string;
  manualAmount: string;
  linkedAccountIds: string[];
  linkedHoldingIds: string[];
  linkedAssetIds: string[];
}

const emptySubscribe = () => () => { };

function getDefaultTargetDate(): string {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() + 3);
  return d.toISOString().slice(0, 10);
}

function getInitialGoalForm(currency: Currency = Currency.INR, targetDate = ''): GoalFormState {
  return {
    name: '',
    description: '',
    goalType: GoalType.WEALTH_MILESTONE,
    targetAmount: '',
    currency,
    targetDate,
    priority: GoalPriority.MEDIUM,
    expectedAnnualReturnRate: '8',
    inflationRate: '5',
    monthlyContributionTarget: '0',
    manualAmount: '0',
    linkedAccountIds: [],
    linkedHoldingIds: [],
    linkedAssetIds: [],
  };
}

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

function getGoalTypeLabel(type: GoalType): string {
  return type
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

interface ProjectionTooltipProps {
  active?: boolean;
  payload?: Array<{
    name?: string;
    value?: number;
    color?: string;
    payload?: { calendarYear?: number; currency?: Currency };
  }>;
}

function ProjectionTooltip({ active, payload }: ProjectionTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const yearLabel = payload[0]?.payload?.calendarYear;
  const currency = payload[0]?.payload?.currency ?? Currency.INR;

  return (
    <div className="p-3 rounded-xl bg-white/95 dark:bg-slate-950/95 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-xs shadow-xl space-y-1.5">
      <p className="font-semibold text-white">Year {yearLabel}</p>
      {payload.map((entry) => (
        <div key={entry.name} className="flex items-center justify-between gap-4">
          <span className="text-slate-300" style={{ color: entry.color }}>
            {entry.name}
          </span>
          <span className="font-mono font-semibold text-white">
            {MoneyUtil.format(String(entry.value ?? 0), currency)}
          </span>
        </div>
      ))}
    </div>
  );
}

export default function GoalsPlannerPage() {
  const isMounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const [overview, setOverview] = useState<GoalsOverviewSummary | null>(null);
  const [projections, setProjections] = useState<WealthProjectionData | null>(null);
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [holdings, setHoldings] = useState<HoldingOption[]>([]);
  const [assets, setAssets] = useState<AssetOption[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  // Simulator controls
  const [horizonYears, setHorizonYears] = useState<number>(15);
  const [monthlySavingsOverride, setMonthlySavingsOverride] = useState<string>('');
  const [simInflationRate, setSimInflationRate] = useState<string>('5');
  const [simSwr, setSimSwr] = useState<string>('4');
  const [annualExpensesOverride, setAnnualExpensesOverride] = useState<string>('');
  const [showRealValues, setShowRealValues] = useState<boolean>(false);
  const [simLoading, setSimLoading] = useState(false);

  // Modals
  const [isGoalModalOpen, setIsGoalModalOpen] = useState(false);
  const [editingGoalId, setEditingGoalId] = useState<string | null>(null);
  const [goalForm, setGoalForm] = useState<GoalFormState>(() => getInitialGoalForm());
  const [savingGoal, setSavingGoal] = useState(false);

  const [contribGoal, setContribGoal] = useState<FinancialGoalItem | null>(null);
  const [contribAmount, setContribAmount] = useState('');
  const [savingContrib, setSavingContrib] = useState(false);

  const loadAll = useCallback(
    async (includeArchivedFlag: boolean) => {
      try {
        const [goalsRes, projRes, accRes, invRes, assetRes] = await Promise.all([
          fetch(`/api/v1/goals?includeArchived=${includeArchivedFlag}`, { cache: 'no-store' }),
          fetch('/api/v1/planning/projections', { cache: 'no-store' }),
          fetch('/api/v1/accounts', { cache: 'no-store' }),
          fetch('/api/v1/investments/holdings', { cache: 'no-store' }),
          fetch('/api/v1/assets', { cache: 'no-store' }),
        ]);

        const [goalsJson, projJson, accJson, invJson, assetJson] = await Promise.all([
          goalsRes.json(),
          projRes.json(),
          accRes.json(),
          invRes.json(),
          assetRes.json(),
        ]);

        setError(null);

        if (!goalsRes.ok || !goalsJson.success) {
          throw new Error(goalsJson.error || 'Failed to load financial goals');
        }
        if (!projRes.ok || !projJson.success) {
          throw new Error(projJson.error || 'Failed to load wealth projections');
        }

        setOverview(goalsJson.data);
        setProjections(projJson.data);

        if (accRes.ok && accJson.success) {
          const list = Array.isArray(accJson.data)
            ? accJson.data
            : accJson.data?.accounts ?? [];
          setAccounts(
            (list as AccountOption[]).filter(
              (a) => !a.isArchived && a.accountType !== AccountType.CREDIT_CARD
            )
          );
        }
        if (invRes.ok && invJson.success) {
          const list = invJson.data?.holdings ?? [];
          setHoldings((list as HoldingOption[]).filter((h) => !h.isArchived));
        }
        if (assetRes.ok && assetJson.success) {
          const list = assetJson.data?.assets ?? [];
          setAssets((list as AssetOption[]).filter((a) => !a.isArchived));
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load goals planner');
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) {
        return loadAll(showArchived);
      }
      return undefined;
    });
    return () => {
      cancelled = true;
    };
  }, [loadAll, showArchived]);

  const handleRunSimulation = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setSimLoading(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = {
        horizonYears,
        inflationRate: simInflationRate || '5',
        safeWithdrawalRate: simSwr || '4',
      };
      if (monthlySavingsOverride.trim() !== '') {
        payload.monthlySavingsOverride = monthlySavingsOverride.trim();
      }
      if (annualExpensesOverride.trim() !== '') {
        payload.annualExpensesOverride = annualExpensesOverride.trim();
      }

      const res = await fetch('/api/v1/planning/projections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Failed to run wealth simulation');
      }
      setProjections(json.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Simulation failed');
    } finally {
      setSimLoading(false);
    }
  };

  const openCreateModal = () => {
    setEditingGoalId(null);
    setGoalForm(getInitialGoalForm(overview?.currency ?? Currency.INR, getDefaultTargetDate()));
    setIsGoalModalOpen(true);
  };

  const openEditModal = (goal: FinancialGoalItem) => {
    setEditingGoalId(goal.id);
    setGoalForm({
      name: goal.name,
      description: goal.description ?? '',
      goalType: goal.goalType,
      targetAmount: goal.targetAmount,
      currency: goal.currency,
      targetDate: goal.targetDate.slice(0, 10),
      priority: goal.priority,
      expectedAnnualReturnRate: goal.expectedAnnualReturnRate,
      inflationRate: goal.inflationRate,
      monthlyContributionTarget: goal.monthlyContributionTarget,
      manualAmount: goal.manualAmount,
      linkedAccountIds: [...goal.linkedAccountIds],
      linkedHoldingIds: [...goal.linkedHoldingIds],
      linkedAssetIds: [...goal.linkedAssetIds],
    });
    setIsGoalModalOpen(true);
  };

  const toggleLinkSelection = (
    field: 'linkedAccountIds' | 'linkedHoldingIds' | 'linkedAssetIds',
    id: string
  ) => {
    setGoalForm((prev) => {
      const exists = prev[field].includes(id);
      return {
        ...prev,
        [field]: exists ? prev[field].filter((x) => x !== id) : [...prev[field], id],
      };
    });
  };

  const handleSaveGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingGoal(true);
    setError(null);

    try {
      const bodyPayload: Record<string, unknown> = {
        name: goalForm.name.trim(),
        description: goalForm.description.trim() || undefined,
        goalType: goalForm.goalType,
        targetAmount: goalForm.targetAmount.trim(),
        currency: goalForm.currency,
        targetDate: goalForm.targetDate,
        priority: goalForm.priority,
        expectedAnnualReturnRate: goalForm.expectedAnnualReturnRate.trim() || '0',
        inflationRate: goalForm.inflationRate.trim() || '0',
        monthlyContributionTarget: goalForm.monthlyContributionTarget.trim() || '0',
        linkedAccountIds: goalForm.linkedAccountIds,
        linkedHoldingIds: goalForm.linkedHoldingIds,
        linkedAssetIds: goalForm.linkedAssetIds,
      };

      if (!editingGoalId) {
        bodyPayload.currentAmount = goalForm.manualAmount.trim() || '0';
        bodyPayload.startDate = new Date().toISOString().slice(0, 10);
      }

      const url = editingGoalId ? `/api/v1/goals/${editingGoalId}` : '/api/v1/goals';
      const method = editingGoalId ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Failed to save goal');
      }

      setIsGoalModalOpen(false);
      await loadAll(showArchived);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save goal');
    } finally {
      setSavingGoal(false);
    }
  };

  const handleRecordContribution = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contribGoal) return;
    setSavingContrib(true);
    setError(null);

    try {
      const res = await fetch(`/api/v1/goals/${contribGoal.id}/contributions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount: contribAmount.trim() }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Failed to record contribution');
      }
      setContribGoal(null);
      setContribAmount('');
      await loadAll(showArchived);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Contribution update failed');
    } finally {
      setSavingContrib(false);
    }
  };

  const handleArchiveGoal = async (goal: FinancialGoalItem) => {
    setError(null);
    try {
      const res = await fetch(`/api/v1/goals/${goal.id}`, { method: 'DELETE' });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || 'Failed to archive goal');
      }
      await loadAll(showArchived);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to archive goal');
    }
  };

  const chartData = useMemo(() => {
    if (!projections) return [];
    return projections.yearlySeries.map((pt) => ({
      calendarYear: pt.calendarYear,
      currency: projections.currency,
      Conservative: Number(showRealValues ? pt.conservativeReal : pt.conservativeNominal),
      Moderate: Number(showRealValues ? pt.moderateReal : pt.moderateNominal),
      Optimistic: Number(showRealValues ? pt.optimisticReal : pt.optimisticNominal),
      Contributed: Number(pt.totalContributed),
    }));
  }, [projections, showRealValues]);

  const currency = overview?.currency ?? projections?.currency ?? Currency.INR;

  return (
    <div className="px-3.5 py-4 sm:p-6 lg:p-8 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:pb-8 max-w-7xl mx-auto w-full min-w-0 w-full space-y-8 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
              <Compass className="w-6 h-6 text-blue-600 dark:text-blue-400" />
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                Financial Goals & Wealth Planner
              </h1>
          </div>
          <p className="mt-1 text-sm text-slate-400">
            Track target milestones, link funding accounts or investments, and simulate multi-scenario wealth trajectories.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              className="rounded border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-cyan-500 focus:ring-cyan-500"
            />
            Show Archived
          </label>

          <button
            type="button"
            onClick={() => void loadAll(showArchived)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-800 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            New Goal
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center gap-3 text-sm text-rose-300">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Overview KPIs */}
      {loading && !overview ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((idx) => (
            <div
              key={idx}
              className="h-28 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 animate-pulse"
            />
          ))}
        </div>
      ) : (
        overview && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
              <p className="text-xs font-medium text-slate-400">Active / Achieved Goals</p>
                <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white font-mono">
                  {overview.activeGoalCount}
                    <span className={`text-sm font-normal ml-2 ${overview.achievedGoalCount > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'}`}>
                      ({overview.achievedGoalCount} achieved)
                    </span>
                </p>
            </div>

            <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
              <p className="text-xs font-medium text-slate-400">Total Funded</p>
                <p className={`mt-2 text-2xl font-bold font-mono ${Number(overview.totalFundedAmount) > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-900 dark:text-slate-100'}`}>
                  {MoneyUtil.format(overview.totalFundedAmount, currency)}
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  of {MoneyUtil.format(overview.totalTargetAmount, currency)} target
                </p>
            </div>

            <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
              <p className="text-xs font-medium text-slate-400">Overall Progress</p>
                <p className="mt-2 text-2xl font-bold text-blue-600 dark:text-blue-400 font-mono">
                  {overview.overallProgressPercentage.toFixed(1)}%
                </p>
                  <div className="mt-2 w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-blue-600"
                      style={{ width: `${Math.min(100, overview.overallProgressPercentage)}%` }}
                    />
                  </div>
                </div>

                <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
                  <p className="text-xs font-medium text-slate-400">Required Monthly Savings</p>
                    <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white font-mono">
                      {MoneyUtil.format(overview.totalRequiredMonthlySavings, currency)}
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                      Planned: {MoneyUtil.format(overview.totalPlannedMonthlySavings, currency)}/mo
                    </p>
                </div>
            </div>
            )
        )}

            {/* Goals Grid */}
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold text-white">Your Financial Goals</h2>
                <span className="text-xs text-slate-400">
                  Estimates assume configured expected return &amp; inflation rates
                </span>
              </div>

              {overview && overview.goals.length === 0 ? (
                <div className="p-8 rounded-2xl bg-white dark:bg-[#111827] border border-dashed border-slate-200 dark:border-slate-800 text-center space-y-3">
                  <Compass className="w-8 h-8 text-cyan-400 mx-auto" />
                  <h3 className="text-base font-semibold text-white">No financial goals yet</h3>
                  <p className="text-xs text-slate-400 max-w-md mx-auto">
                    Create your first emergency fund, home purchase, travel, or retirement goal and link existing accounts or investments to track progress automatically.
                  </p>
                  <button
                    type="button"
                    onClick={openCreateModal}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 text-xs font-semibold hover:bg-cyan-500/25"
                  >
                    <Plus className="w-4 h-4" />
                    Create First Goal
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  {overview?.goals.map((goal) => {
                    const badge = getHealthBadge(goal.healthStatus);
                    const isArchived = goal.status === GoalStatus.ARCHIVED;

                    return (
                      <div
                        key={goal.id}
                        className={`p-5 rounded-2xl bg-white dark:bg-[#111827] border ${isArchived ? 'border-slate-200/70 dark:border-slate-800/50 opacity-70' : 'border-slate-200 dark:border-slate-800'
                          } space-y-4`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-base font-bold text-white">{goal.name}</h3>
                              <span className="px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 text-[11px] font-medium">
                                {getGoalTypeLabel(goal.goalType)}
                              </span>
                              <span className="px-2 py-0.5 rounded-full bg-slate-800/80 text-slate-400 text-[11px]">
                                {goal.priority}
                              </span>
                            </div>
                            {goal.description && (
                              <p className="text-xs text-slate-400">{goal.description}</p>
                            )}
                          </div>

                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-semibold shrink-0 ${badge.className}`}
                          >
                            {goal.healthStatus === GoalHealthStatus.ACHIEVED ? (
                              <CheckCircle2 className="w-3 h-3" />
                            ) : goal.healthStatus === GoalHealthStatus.BEHIND ||
                              goal.healthStatus === GoalHealthStatus.AT_RISK ? (
                              <AlertTriangle className="w-3 h-3" />
                            ) : (
                              <Sparkles className="w-3 h-3" />
                            )}
                            {badge.label}
                          </span>
                        </div>

                        {/* Progress Bar */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-mono font-semibold text-emerald-400">
                              {MoneyUtil.format(goal.effectiveCurrentAmount, goal.currency)}
                            </span>
                            <span className="font-mono text-slate-300">
                              Target: {MoneyUtil.format(goal.targetAmount, goal.currency)} (
                              {goal.progressPercentage.toFixed(1)}%)
                            </span>
                          </div>
                          <div className="w-full h-2.5 rounded-full bg-slate-800 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-blue-600 transition-all"
                              style={{ width: `${Math.min(100, goal.progressPercentage)}%` }}
                            />
                          </div>
                        </div>

                        {/* Metrics Grid */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-1">
                          <div>
                            <span className="text-slate-400">Manual / Linked</span>
                            <p className="mt-0.5 font-mono text-slate-200">
                              {MoneyUtil.format(goal.manualAmount, goal.currency)} /{' '}
                              {MoneyUtil.format(goal.linkedValue, goal.currency)}
                            </p>
                          </div>
                          <div>
                            <span className="text-slate-400">Required / Mo</span>
                            <p className="mt-0.5 font-mono font-semibold text-cyan-300">
                              {MoneyUtil.format(goal.requiredMonthlyContribution, goal.currency)}
                            </p>
                          </div>
                          <div>
                            <span className="text-slate-400">Planned / Mo</span>
                            <p className="mt-0.5 font-mono text-slate-200">
                              {MoneyUtil.format(goal.monthlyContributionTarget, goal.currency)}
                            </p>
                          </div>
                          <div>
                            <span className="text-slate-400">Target Date</span>
                            <p className="mt-0.5 font-mono text-slate-200">
                              {goal.targetDate.slice(0, 10)} ({goal.monthsRemaining}m)
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80 text-xs">
                          <div className="text-slate-400">
                            Inflation-adj. target:{' '}
                            <span className="font-mono text-slate-200">
                              {MoneyUtil.format(goal.inflationAdjustedTarget, goal.currency)}
                            </span>
                            {goal.estimatedCompletionDate && (
                              <>
                                {' · '}Est. completion:{' '}
                                <span className="font-mono text-cyan-300">
                                  {goal.estimatedCompletionDate.slice(0, 10)}
                                </span>
                              </>
                            )}
                          </div>

                          {!isArchived && (
                            <div className="flex items-center gap-2">
                              <Link
                                href={`/goals/${goal.id}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 hover:bg-cyan-500/25 font-semibold"
                              >
                                Details
                              </Link>
                              <button
                                type="button"
                                onClick={() => {
                                  setContribGoal(goal);
                                  setContribAmount('');
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30 hover:bg-blue-100 dark:hover:bg-blue-500/25 font-semibold"
                              >
                                <Wallet className="w-3.5 h-3.5" />
                                Contribute
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditModal(goal)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 text-slate-200 hover:bg-slate-700"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleArchiveGoal(goal)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800/70 text-slate-400 hover:text-rose-300 hover:bg-rose-500/10"
                                title="Archive goal"
                              >
                                <Archive className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Wealth Projections & FI Simulator */}
            {projections && (
              <section className="p-6 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-6">
                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <TrendingUp className="w-5 h-5 text-emerald-400" />
                      <h2 className="text-lg font-semibold text-white">
                        Wealth Trajectory & Financial Independence Simulator
                      </h2>
                      <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[11px] font-semibold">
                        Estimate Only
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-400">
                      Starting from your live Net Worth (
                      <span className="font-mono text-slate-200">
                        {MoneyUtil.format(projections.baselineNetWorth, projections.currency)}
                      </span>
                      ) and Monthly Surplus (
                      <span className="font-mono text-slate-200">
                        {MoneyUtil.format(projections.baselineMonthlySurplus, projections.currency)}
                      </span>
                      ). FI Target Corpus:{' '}
                      <span className="font-mono text-emerald-300 font-semibold">
                        {MoneyUtil.format(projections.fiTargetCorpus, projections.currency)}
                      </span>
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowRealValues(false)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${!showRealValues
                        ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                        : 'bg-slate-50 dark:bg-slate-950 text-slate-400 border-slate-200 dark:border-slate-800'
                        }`}
                    >
                      Nominal
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowRealValues(true)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${showRealValues
                        ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                        : 'bg-slate-50 dark:bg-slate-950 text-slate-400 border-slate-200 dark:border-slate-800'
                        }`}
                    >
                      Inflation-Adjusted
                    </button>
                  </div>
                </div>

                {/* Simulator Controls */}
                <form
                  onSubmit={handleRunSimulation}
                  className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 p-4 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800"
                >
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Horizon (Years)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={horizonYears}
                      onChange={(e) => setHorizonYears(Number(e.target.value) || 15)}
                      className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Monthly Savings Override
                    </label>
                    <input
                      type="text"
                      placeholder={projections.usedMonthlySavings}
                      value={monthlySavingsOverride}
                      onChange={(e) => setMonthlySavingsOverride(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Annual Expenses Override
                    </label>
                    <input
                      type="text"
                      placeholder={projections.estimatedAnnualExpenses}
                      value={annualExpensesOverride}
                      onChange={(e) => setAnnualExpensesOverride(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Inflation (% / yr)
                    </label>
                    <input
                      type="text"
                      value={simInflationRate}
                      onChange={(e) => setSimInflationRate(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Safe Withdrawal (%)
                    </label>
                    <input
                      type="text"
                      value={simSwr}
                      onChange={(e) => setSimSwr(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white font-mono"
                    />
                  </div>

                  <div className="flex items-end">
                    <button
                      type="submit"
                      disabled={simLoading}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 disabled:opacity-50"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      {simLoading ? 'Simulating...' : 'Simulate'}
                    </button>
                  </div>
                </form>

                {/* 3 Scenario Outcome Cards */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {projections.scenarios.map((sc) => (
                    <div
                      key={sc.scenarioName}
                      className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-bold text-white">{sc.scenarioName}</span>
                        <span className="text-xs font-mono text-cyan-300">
                          {sc.annualReturnRate}% / yr
                        </span>
                      </div>
                      <p className="text-xl font-bold font-mono text-emerald-400">
                        {MoneyUtil.format(
                          showRealValues ? sc.projectedRealEndValue : sc.projectedNominalEndValue,
                          projections.currency
                        )}
                      </p>
                      <div className="text-xs text-slate-400 space-y-0.5">
                        <p>
                          Contributed:{' '}
                          <span className="font-mono text-slate-200">
                            {MoneyUtil.format(sc.totalContributed, projections.currency)}
                          </span>
                        </p>
                        <p>
                          Est. FI Timeline:{' '}
                          <span className="font-mono text-slate-200">
                            {sc.estimatedYearsToFI !== null && sc.estimatedYearsToFI !== undefined
                              ? `${sc.estimatedYearsToFI} yrs (${sc.estimatedFIYear})`
                              : 'Beyond 50 yrs'}
                          </span>
                        </p>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Trajectory Chart */}
                <div className="h-80 w-full">
                  {isMounted && chartData.length > 0 && (
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={chartData} margin={{ top: 10, right: 16, left: 8, bottom: 0 }}>
                        <defs>
                          <linearGradient id="optGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#10B981" stopOpacity={0.25} />
                            <stop offset="95%" stopColor="#10B981" stopOpacity={0} />
                          </linearGradient>
                          <linearGradient id="modGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#06B6D4" stopOpacity={0.25} />
                            <stop offset="95%" stopColor="#06B6D4" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                        <XAxis dataKey="calendarYear" stroke="#64748B" fontSize={12} />
                        <YAxis stroke="#64748B" fontSize={12} width={75} />
                        <Tooltip content={<ProjectionTooltip />} />
                        <Legend wrapperStyle={{ fontSize: '12px' }} />
                        <Area
                          type="monotone"
                          dataKey="Optimistic"
                          stroke="#10B981"
                          strokeWidth={2}
                          fillOpacity={1}
                          fill="url(#optGrad)"
                        />
                        <Area
                          type="monotone"
                          dataKey="Moderate"
                          stroke="#06B6D4"
                          strokeWidth={2}
                          fillOpacity={1}
                          fill="url(#modGrad)"
                        />
                        <Area
                          type="monotone"
                          dataKey="Conservative"
                          stroke="#F59E0B"
                          strokeWidth={2}
                          fill="none"
                        />
                        <Area
                          type="monotone"
                          dataKey="Contributed"
                          stroke="#94A3B8"
                          strokeDasharray="4 4"
                          strokeWidth={1.5}
                          fill="none"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  )}
                </div>

                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 flex items-start gap-2.5 text-xs text-slate-400">
                  <Info className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                  <span>{projections.disclaimer}</span>
                </div>
              </section>
            )}

            {/* Create / Edit Goal Modal */}
            {isGoalModalOpen && (
              <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/35 dark:bg-black/60 backdrop-blur-sm p-0 sm:p-4">
                <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 p-6 space-y-5 shadow-2xl">
                  <div className="flex items-center justify-between">
                    <h3 className="text-lg font-bold text-white">
                      {editingGoalId ? 'Edit Financial Goal' : 'Create Financial Goal'}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setIsGoalModalOpen(false)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <form onSubmit={handleSaveGoal} className="space-y-4 text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="sm:col-span-2">
                        <label className="block text-slate-300 font-medium mb-1">Goal Name</label>
                        <input
                          required
                          type="text"
                          value={goalForm.name}
                          onChange={(e) => setGoalForm({ ...goalForm, name: e.target.value })}
                          placeholder="e.g., 6-Month Emergency Fund"
                          className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
                        />
                      </div>

                      <div>
                        <label className="block text-slate-300 font-medium mb-1">Goal Type</label>
                        <CustomSelect
                          value={goalForm.goalType}
                          onChange={(e) =>
                            setGoalForm({ ...goalForm, goalType: e.target.value as GoalType })
                          }
                          className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
                        >
                          {Object.values(GoalType).map((gt) => (
                            <option key={gt} value={gt}>
                              {getGoalTypeLabel(gt)}
                            </option>
                          ))}
                        </CustomSelect>
                      </div>

                      <div>
                        <label className="block text-slate-300 font-medium mb-1">Priority</label>
                        <CustomSelect
                          value={goalForm.priority}
                          onChange={(e) =>
                            setGoalForm({ ...goalForm, priority: e.target.value as GoalPriority })
                          }
                          className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
                        >
                          {Object.values(GoalPriority).map((gp) => (
                            <option key={gp} value={gp}>
                              {gp}
                            </option>
                          ))}
                        </CustomSelect>
                      </div>

                      <div>
                        <label className="block text-slate-300 font-medium mb-1">Target Amount</label>
                        <input
                          required
                          type="text"
                          value={goalForm.targetAmount}
                          onChange={(e) => setGoalForm({ ...goalForm, targetAmount: e.target.value })}
                          placeholder="500000"
                          className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono"
                        />
                      </div>

                      <div>
                        <label className="block text-slate-300 font-medium mb-1">Target Date</label>
                        <input
                          required
                          type="date"
                          value={goalForm.targetDate}
                          onChange={(e) => setGoalForm({ ...goalForm, targetDate: e.target.value })}
                          className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono"
                        />
                      </div>

                      <div>
                        <label className="block text-slate-300 font-medium mb-1">
                          Planned Monthly Savings
                        </label>
                        <input
                          type="text"
                          value={goalForm.monthlyContributionTarget}
                          onChange={(e) =>
                            setGoalForm({ ...goalForm, monthlyContributionTarget: e.target.value })
                          }
                          className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono"
                        />
                      </div>

                      {!editingGoalId && (
                        <div>
                          <label className="block text-slate-300 font-medium mb-1">
                            Initial Manual Allocation
                          </label>
                          <input
                            type="text"
                            value={goalForm.manualAmount}
                            onChange={(e) => setGoalForm({ ...goalForm, manualAmount: e.target.value })}
                            className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono"
                          />
                        </div>
                      )}

                      <div>
                        <label className="block text-slate-300 font-medium mb-1">
                          Expected Return (% / yr)
                        </label>
                        <input
                          type="text"
                          value={goalForm.expectedAnnualReturnRate}
                          onChange={(e) =>
                            setGoalForm({ ...goalForm, expectedAnnualReturnRate: e.target.value })
                          }
                          className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono"
                        />
                      </div>

                      <div>
                        <label className="block text-slate-300 font-medium mb-1">
                          Assumed Inflation (% / yr)
                        </label>
                        <input
                          type="text"
                          value={goalForm.inflationRate}
                          onChange={(e) => setGoalForm({ ...goalForm, inflationRate: e.target.value })}
                          className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono"
                        />
                      </div>
                    </div>

                    {/* Link Existing Accounts / Holdings / Assets */}
                    {(accounts.length > 0 || holdings.length > 0 || assets.length > 0) && (
                      <div className="space-y-3 pt-2 border-t border-slate-800">
                        <p className="text-slate-300 font-semibold">
                          Link Funding Sources (Optional, same currency: {goalForm.currency})
                        </p>

                        {accounts.filter((a) => a.currency === goalForm.currency).length > 0 && (
                          <div>
                            <p className="text-[11px] text-slate-400 mb-1">Liquid Accounts</p>
                            <div className="flex flex-wrap gap-2">
                              {accounts
                                .filter((a) => a.currency === goalForm.currency)
                                .map((acc) => {
                                  const selected = goalForm.linkedAccountIds.includes(acc._id);
                                  return (
                                    <button
                                      key={acc._id}
                                      type="button"
                                      onClick={() => toggleLinkSelection('linkedAccountIds', acc._id)}
                                      className={`px-2.5 py-1 rounded-lg border text-[11px] ${selected
                                        ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-200'
                                        : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-400'
                                        }`}
                                    >
                                      {acc.name}
                                    </button>
                                  );
                                })}
                            </div>
                          </div>
                        )}

                        {holdings.filter((h) => h.currency === goalForm.currency).length > 0 && (
                          <div>
                            <p className="text-[11px] text-slate-400 mb-1">Investment Holdings</p>
                            <div className="flex flex-wrap gap-2">
                              {holdings
                                .filter((h) => h.currency === goalForm.currency)
                                .map((h) => {
                                  const selected = goalForm.linkedHoldingIds.includes(h.id);
                                  return (
                                    <button
                                      key={h.id}
                                      type="button"
                                      onClick={() => toggleLinkSelection('linkedHoldingIds', h.id)}
                                      className={`px-2.5 py-1 rounded-lg border text-[11px] ${selected
                                        ? 'bg-blue-50 border-blue-500/50 text-blue-700 dark:bg-blue-500/20 dark:text-blue-200'
                                        : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-400'
                                        }`}
                                    >
                                      {h.name}
                                    </button>
                                  );
                                })}
                            </div>
                          </div>
                        )}

                        {assets.filter((a) => a.currency === goalForm.currency).length > 0 && (
                          <div>
                            <p className="text-[11px] text-slate-400 mb-1">Tracked Assets</p>
                            <div className="flex flex-wrap gap-2">
                              {assets
                                .filter((a) => a.currency === goalForm.currency)
                                .map((a) => {
                                  const selected = goalForm.linkedAssetIds.includes(a.id);
                                  return (
                                    <button
                                      key={a.id}
                                      type="button"
                                      onClick={() => toggleLinkSelection('linkedAssetIds', a.id)}
                                      className={`px-2.5 py-1 rounded-lg border text-[11px] ${selected
                                        ? 'bg-amber-500/20 border-amber-500/50 text-amber-200'
                                        : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-400'
                                        }`}
                                    >
                                      {a.name}
                                    </button>
                                  );
                                })}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
                      <button
                        type="button"
                        onClick={() => setIsGoalModalOpen(false)}
                        className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 font-medium"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={savingGoal}
                        className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold disabled:opacity-50"
                      >
                        {savingGoal ? 'Saving...' : editingGoalId ? 'Update Goal' : 'Create Goal'}
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}

            {/* Manual Contribution Modal */}
            {contribGoal && (
              <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/35 dark:bg-black/60 backdrop-blur-sm p-0 sm:p-4">
                <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 p-6 space-y-4 shadow-2xl">
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-bold text-white">
                      Adjust Manual Allocation: {contribGoal.name}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setContribGoal(null)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <p className="text-xs text-slate-400">
                    Current manual allocation:{' '}
                    <span className="font-mono text-white">
                      {MoneyUtil.format(contribGoal.manualAmount, contribGoal.currency)}
                    </span>
                    . Enter a positive amount to allocate more or negative to reduce (does not create bank transactions).
                  </p>

                  <form onSubmit={handleRecordContribution} className="space-y-4 text-xs">
                    <div>
                      <label className="block text-slate-300 font-medium mb-1">
                        Adjustment Amount ({contribGoal.currency})
                      </label>
                      <input
                        required
                        type="text"
                        value={contribAmount}
                        onChange={(e) => setContribAmount(e.target.value)}
                        placeholder="10000"
                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono"
                      />
                    </div>

                    <div className="flex justify-end gap-3">
                      <button
                        type="button"
                        onClick={() => setContribGoal(null)}
                        className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={savingContrib}
                        className="px-4 py-2 rounded-xl bg-blue-600 text-white font-bold disabled:opacity-50"
                      >
                        {savingContrib ? 'Updating...' : 'Apply Adjustment'}
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}
          </div>
        );
}

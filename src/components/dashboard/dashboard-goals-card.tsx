'use client';

import React from 'react';
import Link from 'next/link';
import { Compass, ArrowRight, CheckCircle2, AlertTriangle, Sparkles } from 'lucide-react';
import { Currency, GoalHealthStatus } from '@/types/enums';
import { DashboardGoalsSummary } from '@/types/goal';
import { MoneyUtil } from '@/lib/utils/money';

interface DashboardGoalsCardProps {
  goalsSummary?: DashboardGoalsSummary;
}

function getHealthBadge(status: GoalHealthStatus): {
  label: string;
  className: string;
} {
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

export function DashboardGoalsCard({ goalsSummary }: DashboardGoalsCardProps) {
  if (!goalsSummary || (goalsSummary.activeGoalCount === 0 && goalsSummary.achievedGoalCount === 0)) {
    return (
      <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-lg shadow-slate-200/50 dark:shadow-black/20 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center shrink-0">
            <Compass className="w-5 h-5 text-cyan-400" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-white">Financial Goals & Wealth Planner</h3>
            <p className="text-xs text-slate-400">
              Define savings goals, link investments or accounts, and model multi-scenario wealth projections.
            </p>
          </div>
        </div>
        <Link
          href="/goals"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-cyan-500/15 text-cyan-400 border border-cyan-500/30 text-xs font-semibold hover:bg-cyan-500/25 w-fit"
        >
          Plan Your Goals
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>
    );
  }

  const currency = goalsSummary.currency || Currency.INR;
  const overallProgress = Math.min(100, Math.max(0, goalsSummary.overallProgressPercentage));
  const topGoal = goalsSummary.topGoal;
  const topBadge = topGoal ? getHealthBadge(topGoal.healthStatus) : null;

  return (
    <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-lg shadow-slate-200/50 dark:shadow-black/20 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <Compass className="w-4 h-4 text-cyan-400" />
          <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
            Financial Goals & Planning
          </h3>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 text-[11px] font-medium">
            {goalsSummary.activeGoalCount} Active
            {goalsSummary.achievedGoalCount > 0 ? ` · ${goalsSummary.achievedGoalCount} Achieved` : ''}
          </span>
        </div>
        <Link
          href="/goals"
          className="inline-flex items-center gap-1 text-xs font-semibold text-cyan-400 hover:text-cyan-300"
        >
          Open Goals & Simulator
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
        <div>
          <span className="text-slate-400">Funded So Far</span>
          <p className="mt-0.5 text-base font-bold text-emerald-400 font-mono">
            {MoneyUtil.format(goalsSummary.totalFundedAmount || '0', currency)}
          </p>
        </div>
        <div>
          <span className="text-slate-400">Active Goal Targets</span>
          <p className="mt-0.5 text-base font-bold text-white font-mono">
            {MoneyUtil.format(goalsSummary.totalTargetAmount || '0', currency)}
          </p>
        </div>
        <div>
          <span className="text-slate-400">Overall Progress</span>
          <p className="mt-0.5 text-base font-bold text-cyan-400 font-mono">
            {overallProgress.toFixed(1)}%
          </p>
        </div>
        <div>
          <span className="text-slate-400">Priority Goal</span>
          <p className="mt-0.5 text-sm font-semibold text-white truncate">
            {topGoal ? topGoal.name : 'All goals completed'}
          </p>
        </div>
      </div>

      <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
        <div
          className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-emerald-500 transition-all"
          style={{ width: `${overallProgress}%` }}
        />
      </div>

      {topGoal && topBadge && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
          <div className="flex items-center gap-2">
            {topGoal.healthStatus === GoalHealthStatus.ACHIEVED ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            ) : topGoal.healthStatus === GoalHealthStatus.BEHIND ||
              topGoal.healthStatus === GoalHealthStatus.AT_RISK ? (
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
            ) : (
              <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
            )}
            <span className="text-slate-300">
              <span className="font-semibold text-white">{topGoal.name}</span> is{' '}
              <span className="font-mono font-semibold text-cyan-300">
                {topGoal.progressPercentage.toFixed(1)}%
              </span>{' '}
              funded ({MoneyUtil.format(topGoal.remainingAmount, currency)} remaining)
            </span>
          </div>
          <span
            className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-[11px] font-semibold ${topBadge.className}`}
          >
            {topBadge.label}
          </span>
        </div>
      )}
    </div>
  );
}

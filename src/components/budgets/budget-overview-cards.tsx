'use client';

import React from 'react';
import { Wallet, TrendingDown, PiggyBank, Layers, Percent, AlertTriangle } from 'lucide-react';
import { BudgetSpendingStatus } from '@/types/enums';
import { BudgetSummaryData } from '@/types/budget';
import { MoneyUtil } from '@/lib/utils/money';
import { BudgetStatusBadge } from './budget-status-badge';

interface BudgetOverviewCardsProps {
  budget: BudgetSummaryData;
}

export function BudgetOverviewCards({ budget }: BudgetOverviewCardsProps) {
  const hasRollover = Number(budget.totalRolloverAmount) !== 0;
  const isOver = budget.spendingStatus === BudgetSpendingStatus.OVER_BUDGET;
  const isApproaching = budget.spendingStatus === BudgetSpendingStatus.APPROACHING_LIMIT;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {/* 1. Overall Monthly Budget */}
        <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-lg shadow-slate-200/50 dark:shadow-black/20">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Overall Monthly Budget
            </span>
            <Wallet className="w-4 h-4 text-emerald-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-white font-mono">
            {MoneyUtil.format(budget.effectiveOverallLimit, budget.currency)}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Base: {MoneyUtil.format(budget.overallLimit, budget.currency)}
            {hasRollover && (
              <span className="ml-1.5 text-teal-400 font-medium">
                ({Number(budget.totalRolloverAmount) > 0 ? '+' : ''}
                {MoneyUtil.format(budget.totalRolloverAmount, budget.currency)} rollover)
              </span>
            )}
          </p>
        </div>

        {/* 2. Actual Spending */}
        <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-lg shadow-slate-200/50 dark:shadow-black/20">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Actual Spending
            </span>
            <TrendingDown className={`w-4 h-4 ${isOver ? 'text-rose-400' : 'text-slate-400'}`} />
          </div>
          <p className={`mt-2 text-2xl font-bold font-mono ${isOver ? 'text-rose-400' : 'text-white'}`}>
            {MoneyUtil.format(budget.actualSpending, budget.currency)}
          </p>
          <div className="mt-1 flex items-center justify-between text-xs text-slate-400">
            <span>Contra-refund adjusted</span>
            {Number(budget.unallocatedSpending) > 0 && (
              <span className="text-amber-400">
                +{MoneyUtil.format(budget.unallocatedSpending, budget.currency)} unallocated
              </span>
            )}
          </div>
        </div>

        {/* 3. Remaining / Overspent */}
        <div
          className={`p-5 rounded-2xl border shadow-lg shadow-black/20 ${
            isOver
              ? 'bg-rose-950/20 border-rose-500/30'
              : isApproaching
                ? 'bg-amber-950/20 border-amber-500/30'
                : 'bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-800'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              {isOver ? 'Over Budget By' : 'Remaining Budget'}
            </span>
            {isOver ? (
              <AlertTriangle className="w-4 h-4 text-rose-400" />
            ) : (
              <PiggyBank className="w-4 h-4 text-emerald-400" />
            )}
          </div>
          <p
            className={`mt-2 text-2xl font-bold font-mono ${
              isOver ? 'text-rose-400' : 'text-emerald-400'
            }`}
          >
            {isOver
              ? MoneyUtil.format(budget.overspentAmount, budget.currency)
              : MoneyUtil.format(budget.remainingBudget, budget.currency)}
          </p>
          <div className="mt-1.5">
            <BudgetStatusBadge status={budget.spendingStatus} />
          </div>
        </div>

        {/* 4. Utilization Percentage */}
        <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-lg shadow-slate-200/50 dark:shadow-black/20">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Budget Utilization
            </span>
            <Percent className="w-4 h-4 text-teal-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-white font-mono">
            {budget.utilizationPercentage.toFixed(1)}%
          </p>
          <div className="mt-2 w-full h-2 rounded-full bg-slate-800 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${
                isOver
                  ? 'bg-rose-500'
                  : isApproaching
                    ? 'bg-amber-500'
                    : 'bg-emerald-500'
              }`}
              style={{ width: `${Math.min(100, budget.utilizationPercentage)}%` }}
            />
          </div>
        </div>

        {/* 5. Total Allocated */}
        <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-lg shadow-slate-200/50 dark:shadow-black/20">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Total Allocated
            </span>
            <Layers className="w-4 h-4 text-sky-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-white font-mono">
            {MoneyUtil.format(budget.totalAllocated, budget.currency)}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Across {budget.categories.length} expense {budget.categories.length === 1 ? 'category' : 'categories'}
          </p>
        </div>

        {/* 6. Unallocated Amount */}
        <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-lg shadow-slate-200/50 dark:shadow-black/20">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Unallocated Buffer
            </span>
            <Wallet className="w-4 h-4 text-slate-400" />
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-200 font-mono">
            {MoneyUtil.format(budget.unallocatedAmount, budget.currency)}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Available for flexible spending or new allocations
          </p>
        </div>
      </div>
    </div>
  );
}

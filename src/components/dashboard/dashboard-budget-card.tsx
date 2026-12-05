'use client';

import React from 'react';
import Link from 'next/link';
import { Target, ArrowRight, AlertTriangle } from 'lucide-react';
import { BudgetSpendingStatus, Currency } from '@/types/enums';
import { DashboardBudgetCompactSummary } from '@/types/budget';
import { MoneyUtil } from '@/lib/utils/money';

interface DashboardBudgetCardProps {
  budgetSummary?: DashboardBudgetCompactSummary;
}

export function DashboardBudgetCard({ budgetSummary }: DashboardBudgetCardProps) {
  if (!budgetSummary || !budgetSummary.hasActiveBudget) {
    return (
      <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-lg shadow-slate-200/50 dark:shadow-black/20 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center shrink-0">
            <Target className="w-5 h-5 text-emerald-400" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-white">Monthly Budget Planning</h3>
            <p className="text-xs text-slate-400">
              No active budget configured for the current month yet.
            </p>
          </div>
        </div>
        <Link
          href="/budgets"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30 text-xs font-semibold hover:bg-blue-100 dark:hover:bg-blue-500/25 w-fit"
        >
          Set Monthly Budget
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>
    );
  }

  const currency = budgetSummary.currency || Currency.INR;
  const utilization = budgetSummary.utilizationPercentage ?? 0;
  const isOver = budgetSummary.spendingStatus === BudgetSpendingStatus.OVER_BUDGET;
  const isApproaching = budgetSummary.spendingStatus === BudgetSpendingStatus.APPROACHING_LIMIT;

  return (
    <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-lg shadow-slate-200/50 dark:shadow-black/20 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <Target className="w-4 h-4 text-emerald-400" />
          <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
            {budgetSummary.budgetName || 'Current Month Budget'}
          </h3>
        </div>
        <Link
          href="/budgets"
          className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400 hover:text-blue-600 dark:hover:text-blue-300"
        >
          Manage Budgets
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
        <div>
          <span className="text-slate-400">Monthly Limit</span>
          <p className="mt-0.5 text-base font-bold text-white font-mono">
            {MoneyUtil.format(budgetSummary.effectiveOverallLimit || '0', currency)}
          </p>
        </div>
        <div>
          <span className="text-slate-400">Spent So Far</span>
          <p className={`mt-0.5 text-base font-bold font-mono ${isOver ? 'text-rose-400' : 'text-white'}`}>
            {MoneyUtil.format(budgetSummary.actualSpending || '0', currency)}
          </p>
        </div>
        <div>
          <span className="text-slate-400">Remaining</span>
          <p className="mt-0.5 text-base font-bold text-emerald-400 font-mono">
            {MoneyUtil.format(budgetSummary.remainingBudget || '0', currency)}
          </p>
        </div>
        <div>
          <span className="text-slate-400">Utilization</span>
          <p className="mt-0.5 text-base font-bold text-white font-mono">{utilization.toFixed(1)}%</p>
        </div>
      </div>

      <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
        <div
          className={`h-full rounded-full transition-all ${
            isOver ? 'bg-rose-500' : isApproaching ? 'bg-amber-500' : 'bg-emerald-500'
          }`}
          style={{ width: `${Math.min(100, utilization)}%` }}
        />
      </div>

      {budgetSummary.approachingCategories.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-400">
            <AlertTriangle className="w-3.5 h-3.5" />
            Attention:
          </span>
          {budgetSummary.approachingCategories.map((cat) => (
            <span
              key={cat.categoryId}
              className={`text-[11px] px-2.5 py-0.5 rounded-full border ${
                cat.status === BudgetSpendingStatus.OVER_BUDGET
                  ? 'bg-rose-500/10 text-rose-300 border-rose-500/20'
                  : 'bg-amber-500/10 text-amber-300 border-amber-500/20'
              }`}
            >
              {cat.categoryName} ({cat.utilizationPercentage.toFixed(0)}%)
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

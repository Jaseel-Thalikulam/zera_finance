'use client';

import React from 'react';
import { AlertCircle, Tag } from 'lucide-react';
import { BudgetSpendingStatus, Currency } from '@/types/enums';
import { BudgetCategoryPerformance } from '@/types/budget';
import { MoneyUtil } from '@/lib/utils/money';
import { BudgetStatusBadge } from './budget-status-badge';

interface BudgetCategoryCardsProps {
  categories: BudgetCategoryPerformance[];
  currency: Currency;
  unallocatedSpending: string;
}

export function BudgetCategoryCards({
  categories,
  currency,
  unallocatedSpending,
}: BudgetCategoryCardsProps) {
  if (categories.length === 0) {
    return (
      <div className="p-8 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-center">
        <Tag className="w-8 h-8 text-slate-500 mx-auto mb-3" />
        <h3 className="text-sm font-semibold text-white">No Category Allocations Yet</h3>
        <p className="text-xs text-slate-400 mt-1">
          Edit this budget to assign spending limits to specific expense categories.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold text-white">Category Allocations</h2>
          <p className="text-xs text-slate-400">
            Live spending against category limits (splits unwound, refunds deducted)
          </p>
        </div>
        {Number(unallocatedSpending) > 0 && (
          <div className="flex items-center gap-1.5 text-xs text-amber-400 bg-amber-500/10 border border-amber-500/20 px-3 py-1.5 rounded-lg">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>
              Unallocated category spending: {MoneyUtil.format(unallocatedSpending, currency)}
            </span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {categories.map((cat) => {
          const isOver = cat.status === BudgetSpendingStatus.OVER_BUDGET;
          const isApproaching = cat.status === BudgetSpendingStatus.APPROACHING_LIMIT;
          const isExhausted = cat.status === BudgetSpendingStatus.BUDGET_EXHAUSTED;
          const hasRollover = Number(cat.rolloverAmount) !== 0;

          const borderClass = isOver
            ? 'border-rose-500/40 bg-rose-950/10'
            : isApproaching || isExhausted
              ? 'border-amber-500/40 bg-amber-950/10'
              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]';

          const barColor = isOver
            ? 'bg-rose-500'
            : isExhausted
              ? 'bg-orange-500'
              : isApproaching
                ? 'bg-amber-500'
                : 'bg-emerald-500';

          return (
            <div
              key={cat.categoryId}
              className={`p-5 rounded-2xl border shadow-lg shadow-black/20 flex flex-col justify-between gap-4 ${borderClass}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border border-white/10"
                    style={{ backgroundColor: `${cat.categoryColor || '#64748B'}22` }}
                  >
                    <Tag
                      className="w-4 h-4"
                      style={{ color: cat.categoryColor || '#94A3B8' }}
                    />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-white truncate">
                      {cat.categoryName}
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      Limit: {MoneyUtil.format(cat.effectiveLimit, currency)}
                      {hasRollover && (
                        <span className="ml-1 text-teal-400">
                          ({Number(cat.rolloverAmount) > 0 ? '+' : ''}
                          {MoneyUtil.format(cat.rolloverAmount, currency)})
                        </span>
                      )}
                    </p>
                  </div>
                </div>
                <BudgetStatusBadge status={cat.status} />
              </div>

              <div className="space-y-2">
                <div className="flex items-baseline justify-between text-xs">
                  <span className="text-slate-400">
                    Spent:{' '}
                    <strong className="text-white font-mono">
                      {MoneyUtil.format(cat.actualSpending, currency)}
                    </strong>
                  </span>
                  <span className="font-mono font-semibold text-slate-300">
                    {cat.utilizationPercentage.toFixed(1)}%
                  </span>
                </div>

                <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${barColor}`}
                    style={{ width: `${Math.min(100, cat.utilizationPercentage)}%` }}
                  />
                </div>

                <div className="flex items-center justify-between text-xs pt-1">
                  {isOver ? (
                    <span className="text-rose-400 font-medium">
                      Over by {MoneyUtil.format(cat.overspentAmount, currency)}
                    </span>
                  ) : (
                    <span className="text-emerald-400 font-medium">
                      {MoneyUtil.format(cat.remainingAmount, currency)} left
                    </span>
                  )}
                  {cat.likelyToExceed && !isOver && (
                    <span className="text-[11px] text-amber-400">
                      Est. {MoneyUtil.format(cat.projectedSpending, currency)}
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

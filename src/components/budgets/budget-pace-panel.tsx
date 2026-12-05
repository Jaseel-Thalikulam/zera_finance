'use client';

import React from 'react';
import { Activity, AlertTriangle, Info } from 'lucide-react';
import { Currency } from '@/types/enums';
import { BudgetSpendingPace } from '@/types/budget';
import { MoneyUtil } from '@/lib/utils/money';
import { BudgetStatusBadge } from './budget-status-badge';

interface BudgetPacePanelProps {
  pace: BudgetSpendingPace;
  currency: Currency;
}

export function BudgetPacePanel({ pace, currency }: BudgetPacePanelProps) {
  const isProjectedOver = Number(pace.projectedOverspendAmount) > 0;

  return (
    <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-lg shadow-slate-200/50 dark:shadow-black/20 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-sky-400" />
          <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
            Spending Pace & Month-End Projection
          </h3>
        </div>
        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1 rounded-full bg-sky-500/10 text-sky-300 border border-sky-500/20 w-fit">
          <Info className="w-3 h-3" />
          Estimated Projection (Not Actual Results)
        </span>
      </div>

      {pace.insufficientData ? (
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 text-xs text-slate-400">
          {pace.elapsedDays === 0
            ? 'This budget is for a future month. Pace projections will begin once the month starts.'
            : 'Insufficient spending history in this period to project month-end spending yet.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800">
            <span className="text-[11px] text-slate-400 uppercase tracking-wider">
              Daily Pace ({pace.elapsedDays}/{pace.totalDaysInMonth} days)
            </span>
            <p className="mt-1 text-lg font-bold text-white font-mono">
              {MoneyUtil.format(pace.averageDailySpending, currency)}/day
            </p>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800">
            <span className="text-[11px] text-slate-400 uppercase tracking-wider">
              Actual Spending So Far
            </span>
            <p className="mt-1 text-lg font-bold text-white font-mono">
              {MoneyUtil.format(pace.actualSpendingSoFar, currency)}
            </p>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800">
            <span className="text-[11px] text-slate-400 uppercase tracking-wider">
              Est. Month-End Spending
            </span>
            <p
              className={`mt-1 text-lg font-bold font-mono ${
                isProjectedOver ? 'text-rose-400' : 'text-sky-300'
              }`}
            >
              {MoneyUtil.format(pace.expectedMonthEndSpending, currency)}
            </p>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800">
            <span className="text-[11px] text-slate-400 uppercase tracking-wider">
              {isProjectedOver ? 'Est. Projected Overspend' : 'Est. Remaining at Month-End'}
            </span>
            <p
              className={`mt-1 text-lg font-bold font-mono ${
                isProjectedOver ? 'text-rose-400' : 'text-emerald-400'
              }`}
            >
              {isProjectedOver
                ? MoneyUtil.format(pace.projectedOverspendAmount, currency)
                : MoneyUtil.format(pace.projectedRemainingBudget, currency)}
            </p>
          </div>
        </div>
      )}

      {pace.categoriesAtRisk.length > 0 && (
        <div className="pt-2 border-t border-slate-800/80">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-400 mb-2">
            <AlertTriangle className="w-3.5 h-3.5" />
            <span>Categories At Risk / Likely to Exceed Limit</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {pace.categoriesAtRisk.map((risk) => (
              <div
                key={risk.categoryId}
                className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 text-xs"
              >
                <div className="min-w-0 pr-2">
                  <p className="font-medium text-white truncate">{risk.categoryName}</p>
                  <p className="text-[11px] text-slate-400 font-mono">
                    Est. {MoneyUtil.format(risk.projectedSpending, currency)} /{' '}
                    {MoneyUtil.format(risk.effectiveLimit, currency)}
                  </p>
                </div>
                <BudgetStatusBadge status={risk.status} />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

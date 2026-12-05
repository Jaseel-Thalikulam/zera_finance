'use client';

import React from 'react';
import { Calendar, Archive } from 'lucide-react';
import { BudgetStatus } from '@/types/enums';
import { BudgetListItem } from '@/types/budget';
import { MoneyUtil } from '@/lib/utils/money';
import { BudgetStatusBadge } from './budget-status-badge';

interface BudgetHistoryListProps {
  budgets: BudgetListItem[];
  selectedBudgetId?: string;
  onSelectBudget: (budgetId: string) => void;
}

const SHORT_MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

export function BudgetHistoryList({
  budgets,
  selectedBudgetId,
  onSelectBudget,
}: BudgetHistoryListProps) {
  if (budgets.length === 0) {
    return null;
  }

  return (
            <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Calendar className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <h3 className="text-xs sm:text-sm font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 truncate">
                    Monthly Budget History
                  </h3>
                </div>
                <span className="text-xs text-slate-500 dark:text-slate-400 shrink-0">{budgets.length} period(s)</span>
              </div>

                {/* Mobile Card List */}
                <div className="md:hidden space-y-2.5">
                  {budgets.map((item) => {
                    const isSelected = item.id === selectedBudgetId;
                    const isArchived = item.status === BudgetStatus.ARCHIVED;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onSelectBudget(item.id)}
                        className={`w-full text-left p-3.5 rounded-xl border transition-colors space-y-2 cursor-pointer ${isSelected
                            ? 'bg-blue-50/70 dark:bg-blue-500/10 border-blue-200 dark:border-blue-500/30'
                            : 'bg-slate-50/70 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800'
                          }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                              {SHORT_MONTHS[item.month - 1]} {item.year} · {item.name}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                              <span>{item.financialYearLabel}</span>
                              {isArchived && <span>· Archived</span>}
                            </div>
                          </div>
                          <BudgetStatusBadge status={item.spendingStatus} />
                        </div>
                        <div className="grid grid-cols-3 gap-2 text-xs pt-2 border-t border-slate-200/70 dark:border-slate-800">
                          <div>
                            <span className="block text-[10px] text-slate-500 dark:text-slate-400">Planned</span>
                            <span className="font-mono font-semibold text-slate-900 dark:text-slate-200">
                              {MoneyUtil.format(item.overallLimit, item.currency)}
                            </span>
                          </div>
                          <div>
                            <span className="block text-[10px] text-slate-500 dark:text-slate-400">Spent</span>
                            <span className="font-mono font-semibold text-slate-900 dark:text-white">
                              {MoneyUtil.format(item.actualSpending, item.currency)}
                            </span>
                          </div>
                          <div className="text-right">
                            <span className="block text-[10px] text-slate-500 dark:text-slate-400">Used</span>
                            <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                              {item.utilizationPercentage.toFixed(1)}%
                            </span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        <th className="py-2.5 pr-4">Period</th>
                        <th className="py-2.5 px-4">Budget Name</th>
                        <th className="py-2.5 px-4 text-right">Planned</th>
                        <th className="py-2.5 px-4 text-right">Actual Spent</th>
                        <th className="py-2.5 px-4 text-right">Remaining</th>
                        <th className="py-2.5 px-4 text-right">Utilized</th>
                        <th className="py-2.5 pl-4 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60 text-xs">
                      {budgets.map((item) => {
                        const isSelected = item.id === selectedBudgetId;
                        const isArchived = item.status === BudgetStatus.ARCHIVED;

                        return (
                          <tr
                            key={item.id}
                            onClick={() => onSelectBudget(item.id)}
                            className={`cursor-pointer transition-colors ${isSelected
                                ? 'bg-emerald-500/10'
                                : 'hover:bg-slate-800/40'
                              }`}
                          >
                            <td className="py-3 pr-4 whitespace-nowrap">
                              <div className="font-semibold text-white">
                                {SHORT_MONTHS[item.month - 1]} {item.year}
                              </div>
                              <div className="text-[10px] text-slate-400">{item.financialYearLabel}</div>
                            </td>
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-2">
                                <span className="font-medium text-slate-200">{item.name}</span>
                                {isArchived && (
                                  <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                                    <Archive className="w-2.5 h-2.5" />
                                    Archived
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-right font-mono text-slate-200">
                              {MoneyUtil.format(item.overallLimit, item.currency)}
                            </td>
                            <td className="py-3 px-4 text-right font-mono text-white">
                              {MoneyUtil.format(item.actualSpending, item.currency)}
                            </td>
                            <td className="py-3 px-4 text-right font-mono text-emerald-400">
                              {MoneyUtil.format(item.remainingBudget, item.currency)}
                            </td>
                            <td className="py-3 px-4 text-right font-mono text-slate-300">
                              {item.utilizationPercentage.toFixed(1)}%
                            </td>
                            <td className="py-3 pl-4 text-right">
                              <BudgetStatusBadge status={item.spendingStatus} />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
              );
}

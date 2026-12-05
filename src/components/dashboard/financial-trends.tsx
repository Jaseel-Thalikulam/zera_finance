'use client';

import React from 'react';
import { MonthlyCashFlowTrend } from '@/services/dashboard-service';
import { MoneyUtil } from '@/lib/utils/money';
import { Currency } from '@/types/enums';
import { TrendingUp, TrendingDown, PiggyBank, Wallet } from 'lucide-react';

interface FinancialTrendsProps {
  trends: MonthlyCashFlowTrend[];
}

export function FinancialTrends({ trends }: FinancialTrendsProps) {
  if (trends.length === 0) return null;

  return (
    <div className="space-y-3">
      <h3 className="text-xs sm:text-sm font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
        Historical Performance
      </h3>

      {/* Mobile Card List */}
      <div className="md:hidden space-y-2.5">
        {trends.map((item) => {
          const isNetPositive = Number(item.netCashFlow) >= 0;
          return (
            <div
              key={item.monthKey}
              className="p-3.5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-xs space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-slate-900 dark:text-white">{item.monthLabel}</span>
                  <span className={`text-xs font-semibold ${Number(item.netCashFlow) > 0 ? 'text-emerald-700 dark:text-emerald-400' : Number(item.netCashFlow) < 0 ? 'text-rose-700 dark:text-rose-400' : 'text-slate-500 dark:text-slate-400'}`}>
                    {MoneyUtil.format(Math.abs(Number(item.netCashFlow)), Currency.INR)} {isNetPositive ? 'surplus' : 'deficit'}
                  </span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <span className="block text-[10px] text-slate-500 dark:text-slate-400">Income</span>
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                      {MoneyUtil.format(item.income, Currency.INR)}
                    </span>
                </div>
                <div>
                  <span className="block text-[10px] text-slate-500 dark:text-slate-400">Expenses</span>
                    <span className="font-semibold text-rose-700 dark:text-rose-400">
                      {MoneyUtil.format(item.expenses, Currency.INR)}
                    </span>
                </div>
                <div className="text-right">
                  <span className="block text-[10px] text-slate-500 dark:text-slate-400">Liquid</span>
                  <span className="font-semibold text-blue-600 dark:text-cyan-300">
                    {MoneyUtil.format(item.liquidAssetBalance, Currency.INR)}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Desktop Table */}
      <div className="hidden md:block rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-950/70 text-slate-400 border-b border-slate-200 dark:border-slate-800 uppercase font-semibold text-[10px] tracking-wider">
              <tr>
                <th className="py-3 px-4">Month</th>
                <th className="py-3 px-4 text-right">
                  <span className="flex items-center justify-end gap-1">
                    <TrendingUp className="w-3.5 h-3.5 text-emerald-400" /> Income
                  </span>
                </th>
                <th className="py-3 px-4 text-right">
                  <span className="flex items-center justify-end gap-1">
                    <TrendingDown className="w-3.5 h-3.5 text-rose-400" /> Expenses
                  </span>
                </th>
                <th className="py-3 px-4 text-right">
                  <span className="flex items-center justify-end gap-1">
                    <PiggyBank className="w-3.5 h-3.5 text-teal-400" /> Net Cash Flow
                  </span>
                </th>
                <th className="py-3 px-4 text-right">
                  <span className="flex items-center justify-end gap-1">
                    <Wallet className="w-3.5 h-3.5 text-cyan-400" /> Liquid Balance
                  </span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-medium">
              {trends.map((item) => {
                return (
                  <tr key={item.monthKey} className="hover:bg-slate-800/20 transition-colors">
                    <td className="py-3 px-4 text-white font-semibold">{item.monthLabel}</td>
                      <td className="py-3 px-4 text-right text-emerald-700 dark:text-emerald-400">
                        {MoneyUtil.format(item.income, Currency.INR)}
                      </td>
                        <td className="py-3 px-4 text-right text-rose-700 dark:text-rose-400">
                          {MoneyUtil.format(item.expenses, Currency.INR)}
                        </td>
                          <td className={`py-3 px-4 text-right font-semibold ${Number(item.netCashFlow) > 0 ? 'text-emerald-700 dark:text-emerald-400' : Number(item.netCashFlow) < 0 ? 'text-rose-700 dark:text-rose-400' : 'text-slate-500 dark:text-slate-400'}`}>
                            {MoneyUtil.format(Math.abs(Number(item.netCashFlow)), Currency.INR)}
                          </td>
                          <td className="py-3 px-4 text-right text-cyan-300">
                            {MoneyUtil.format(item.liquidAssetBalance, Currency.INR)}
                          </td>
                        </tr>
                        );
                  })}
                      </tbody>
                    </table>
                  </div>
          </div>
        </div>
        );
}

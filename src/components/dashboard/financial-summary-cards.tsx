'use client';

import React from 'react';
import {
  Wallet,
  CreditCard,
  Scale,
  TrendingUp,
  TrendingDown,
  PiggyBank,
  AlertTriangle,
  Info,
} from 'lucide-react';
import { FinancialSummary } from '@/services/dashboard-service';
import { MoneyUtil } from '@/lib/utils/money';
import { Currency } from '@/types/enums';

interface FinancialSummaryCardsProps {
  summary: FinancialSummary;
  periodLabel: string;
}

export function FinancialSummaryCards({ summary, periodLabel }: FinancialSummaryCardsProps) {
  const isNetPositive = Number(summary.netLiquidPosition) >= 0;
  const isCashFlowPositive = Number(summary.periodNetCashFlow) >= 0;

  return (
    <div className="space-y-4">
      {/* Multi-Currency Warning Banner (if user holds foreign accounts) */}
      {summary.hasMixedCurrencies && (
        <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-300 text-xs flex items-center gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
          <span>
            Multi-currency accounts detected ({summary.nonPrimaryCurrencies.join(', ')}). Liquid totals reflect primary currency (<strong>{summary.currency}</strong>) without unverified exchange rate conversion.
          </span>
        </div>
      )}

      {/* 6 Core Financial Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {/* 1. Total Liquid Assets */}
        <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-lg shadow-slate-200/50 dark:shadow-black/20 backdrop-blur-xl relative overflow-hidden group hover:border-slate-700/80 transition-all">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Total Liquid Assets
            </span>
            <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-400 flex items-center justify-center">
              <Wallet className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-bold tracking-tight text-white mb-1.5">
            {MoneyUtil.format(summary.totalLiquidAssets, Currency.INR)}
          </div>
          <p className="text-xs text-slate-400 flex items-center gap-1.5">
            <span className="inline-block w-2 h-2 rounded-full bg-emerald-500" />
            Bank accounts, cash & digital wallets
          </p>
        </div>

        {/* 2. Total Credit Card Debt */}
        <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-lg shadow-slate-200/50 dark:shadow-black/20 backdrop-blur-xl relative overflow-hidden group hover:border-slate-700/80 transition-all">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Credit Card Debt
            </span>
            <div className="w-8 h-8 rounded-lg bg-rose-500/10 text-rose-400 flex items-center justify-center">
              <CreditCard className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-bold tracking-tight text-rose-400 mb-1.5">
            {MoneyUtil.format(summary.totalCreditCardDebt, Currency.INR)}
          </div>
          <p className="text-xs text-slate-400 flex items-center gap-1.5">
            <span className="inline-block w-2 h-2 rounded-full bg-rose-500" />
            Outstanding revolving liability
          </p>
        </div>

        {/* 3. Net Liquid Position */}
        <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-lg shadow-slate-200/50 dark:shadow-black/20 backdrop-blur-xl relative overflow-hidden group hover:border-slate-700/80 transition-all">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Net Liquid Position
              </span>
              <span title="Liquid Assets minus Credit Card Debt (excluding illiquid assets and loans)" className="cursor-help">
                <Info className="w-3.5 h-3.5 text-slate-500" />
              </span>
            </div>
            <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${isNetPositive ? 'bg-cyan-500/10 text-cyan-400' : 'bg-amber-500/10 text-amber-400'}`}>
              <Scale className="w-4 h-4" />
            </div>
          </div>
          <div className={`text-2xl sm:text-3xl font-bold tracking-tight mb-1.5 ${isNetPositive ? 'text-cyan-300' : 'text-amber-400'}`}>
            {MoneyUtil.format(summary.netLiquidPosition, Currency.INR)}
          </div>
          <p className="text-xs text-slate-400">
            Liquid Assets − Credit Card Debt
          </p>
        </div>

        {/* 4. Period Income */}
          <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-xs relative overflow-hidden group transition-colors">
            <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Period Income
                </span>
                  <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                    <TrendingUp className="w-4 h-4" />
                  </div>
                </div>
                  <div className={`text-2xl sm:text-3xl font-bold tracking-tight mb-1.5 ${Number(summary.periodIncome) > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'}`}>
                    {MoneyUtil.format(summary.periodIncome, Currency.INR)}
                  </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate" title={periodLabel}>
                      Total inflows in {periodLabel}
                    </p>
                </div>

                {/* 5. Period Expenses */}
                  <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-xs relative overflow-hidden group transition-colors">
                    <div className="flex items-center justify-between mb-3">
                        <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Period Expenses
                        </span>
                          <div className="w-8 h-8 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center">
                            <TrendingDown className="w-4 h-4" />
                          </div>
                        </div>
                          <div className={`text-2xl sm:text-3xl font-bold tracking-tight mb-1.5 ${Number(summary.periodExpenses) > 0 ? 'text-rose-700 dark:text-rose-400' : 'text-slate-500 dark:text-slate-400'}`}>
                            {MoneyUtil.format(summary.periodExpenses, Currency.INR)}
                          </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              Contra-refunds deducted; transfers excluded
                            </p>
                        </div>

                        {/* 6. Period Net Cash Flow */}
                          <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-xs relative overflow-hidden group transition-colors">
                            <div className="flex items-center justify-between mb-3">
                                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                  Net Cash Flow
                                </span>
                                  <div className="w-8 h-8 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                                    <PiggyBank className="w-4 h-4" />
                                  </div>
                                </div>
                                  <div
                                    className={`text-2xl sm:text-3xl font-bold tracking-tight mb-1.5 ${Number(summary.periodNetCashFlow) > 0
                                        ? 'text-emerald-700 dark:text-emerald-400'
                                        : Number(summary.periodNetCashFlow) < 0
                                          ? 'text-rose-700 dark:text-rose-400'
                                          : 'text-slate-500 dark:text-slate-400'
                                      }`}
                                  >
                                    {MoneyUtil.format(Math.abs(Number(summary.periodNetCashFlow)), Currency.INR)}
                                  </div>
                                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                                      <span>
                                        {isCashFlowPositive ? (Number(summary.periodNetCashFlow) === 0 ? 'Unchanged' : 'Net Surplus') : 'Net Deficit'}
                                      </span>
                                      <span className={`font-semibold px-2 py-0.5 rounded-full text-[11px] ${summary.savingsRatePercentage > 0
                                            ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20'
                                            : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                                        }`}>
                                        {summary.savingsRatePercentage}% saved
                                      </span>
                                    </div>
                                  </div>
                                </div>
                            </div>
                            );
}

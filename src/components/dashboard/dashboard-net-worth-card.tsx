'use client';

import React from 'react';
import Link from 'next/link';
import { Scale, ArrowRight, AlertTriangle } from 'lucide-react';
import { Currency } from '@/types/enums';
import { DashboardNetWorthSummary } from '@/types/investment';
import { MoneyUtil } from '@/lib/utils/money';

interface DashboardNetWorthCardProps {
  netWorthSummary?: DashboardNetWorthSummary;
}

export function DashboardNetWorthCard({ netWorthSummary }: DashboardNetWorthCardProps) {
  if (!netWorthSummary) return null;

  const currency = netWorthSummary.currency || Currency.INR;
  const isPositive = Number(netWorthSummary.netWorth) >= 0;

  return (
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Scale className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <h3 className="text-xs sm:text-sm font-semibold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                  Comprehensive Net Worth
                </h3>
                  <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-500/30">
                    Total Assets − Total Liabilities
                  </span>
              </div>
              <div className="flex items-center gap-4">
                <Link
                  href="/investments"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300"
                >
                  Investments
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
                <Link
                  href="/assets"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-blue-600 dark:hover:text-blue-300"
                >
                  Assets
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
          </div>

          {netWorthSummary.hasMixedCurrencies && (
              <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 text-amber-800 dark:text-amber-300 text-xs flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  Foreign-currency holdings/assets ({netWorthSummary.nonPrimaryCurrencies.join(', ')}) are
                  excluded from primary {currency} Net Worth without supported FX conversion.
                </span>
              </div>
      )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
                <div>
                  <span className="text-slate-500 dark:text-slate-400">Net Worth</span>
                  <p
                    className={`mt-0.5 text-xl font-extrabold font-mono ${
                      isPositive ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'
                    }`}
                  >
                  {MoneyUtil.format(Math.abs(Number(netWorthSummary.netWorth)), currency)}
                </p>
                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                  {isPositive ? 'Positive net position' : 'Net deficit'}
                </p>
              </div>
              <div>
                  <span className="text-slate-500 dark:text-slate-400">Total Assets</span>
                  <p className="mt-0.5 text-base font-bold text-slate-900 dark:text-white font-mono">
                    {MoneyUtil.format(netWorthSummary.totalAssets, currency)}
                  </p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">
                      Inv: {MoneyUtil.format(netWorthSummary.totalInvestmentValue, currency)} • Assets:{' '}
                      {MoneyUtil.format(netWorthSummary.totalTrackedAssetsValue, currency)}
                    </p>
                  </div>
                  <div>
                      <span className="text-slate-500 dark:text-slate-400">Total Liabilities</span>
                      <p className="mt-0.5 text-base font-bold text-rose-700 dark:text-rose-400 font-mono">
                        {MoneyUtil.format(netWorthSummary.totalLiabilities, currency)}
                      </p>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400">
                          CC: {MoneyUtil.format(netWorthSummary.totalCreditCardDebt, currency)} • Loans:{' '}
                          {MoneyUtil.format(netWorthSummary.totalLoanPrincipal, currency)}
                        </p>
                      </div>
                      <div>
                          <span className="text-slate-500 dark:text-slate-400">Liquid Assets</span>
                          <p className="mt-0.5 text-base font-bold text-blue-700 dark:text-blue-400 font-mono">
                            {MoneyUtil.format(netWorthSummary.totalLiquidAssets, currency)}
                          </p>
                          <p className="text-[10px] text-slate-500 dark:text-slate-400">Bank, Cash & Digital Wallets</p>
                      </div>
                  </div>
              </div>
              );
}

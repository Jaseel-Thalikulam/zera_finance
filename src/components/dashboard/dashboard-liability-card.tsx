'use client';

import React from 'react';
import Link from 'next/link';
import { Landmark, ArrowRight, AlertTriangle, CreditCard } from 'lucide-react';
import { Currency } from '@/types/enums';
import { DashboardLiabilitySummary } from '@/types/loan';
import { MoneyUtil } from '@/lib/utils/money';

interface DashboardLiabilityCardProps {
  liabilitySummary?: DashboardLiabilitySummary;
}

export function DashboardLiabilityCard({ liabilitySummary }: DashboardLiabilityCardProps) {
  if (!liabilitySummary) return null;

  const currency = liabilitySummary.currency || Currency.INR;

  return (
    <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-lg shadow-slate-200/50 dark:shadow-black/20 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <Landmark className="w-4 h-4 text-amber-400" />
          <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
            Loans, EMIs & Credit Utilization
          </h3>
        </div>
        <Link
          href="/loans"
          className="inline-flex items-center gap-1 text-xs font-semibold text-amber-400 hover:text-amber-300"
        >
          Manage Loans
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
        <div>
          <span className="text-slate-400">Outstanding Loan Principal</span>
          <p className="mt-0.5 text-base font-bold text-white font-mono">
            {MoneyUtil.format(liabilitySummary.totalOutstandingLoanPrincipal, currency)}
          </p>
        </div>
        <div>
          <span className="text-slate-400">Monthly EMI Commitments</span>
          <p className="mt-0.5 text-base font-bold text-amber-300 font-mono">
            {MoneyUtil.format(liabilitySummary.monthlyEmiCommitments, currency)}
          </p>
        </div>
        <div>
          <span className="text-slate-400">Upcoming EMIs (30d)</span>
          <p className="mt-0.5 text-base font-bold text-slate-200 font-mono">
            {MoneyUtil.format(liabilitySummary.upcomingEmiTotal30Days, currency)} (
            {liabilitySummary.upcomingEmiCount30Days})
          </p>
        </div>
        <div>
          <span className="text-slate-400">Credit Card Utilization</span>
          <p className="mt-0.5 text-base font-bold text-white font-mono flex items-center gap-1.5">
            <CreditCard className="w-4 h-4 text-rose-400" />
            {Number(liabilitySummary.creditCardLimitTotal) > 0
              ? `${liabilitySummary.creditCardUtilizationPercentage.toFixed(1)}%`
              : MoneyUtil.format(liabilitySummary.creditCardOutstanding, currency)}
          </p>
        </div>
      </div>

      {liabilitySummary.overdueLoanInstallmentCount > 0 && (
        <div className="flex items-center justify-between pt-3 border-t border-slate-800/80 text-xs">
          <div className="flex items-center gap-2 text-rose-400 font-semibold">
            <AlertTriangle className="w-4 h-4" />
            <span>
              {liabilitySummary.overdueLoanInstallmentCount} overdue loan installment(s) totaling{' '}
              {MoneyUtil.format(liabilitySummary.overdueLoanAmount, currency)}
            </span>
          </div>
          <Link
            href="/loans"
            className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-rose-500/10 text-rose-300 border border-rose-500/20 hover:bg-rose-500/20"
          >
            Review Overdue
          </Link>
        </div>
      )}
    </div>
  );
}

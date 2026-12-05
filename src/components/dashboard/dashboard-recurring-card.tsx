'use client';

import React from 'react';
import Link from 'next/link';
import { Repeat, ArrowRight, CalendarClock, CreditCard } from 'lucide-react';
import { Currency, TransactionType } from '@/types/enums';
import { DashboardRecurringSummary } from '@/types/recurring';
import { MoneyUtil } from '@/lib/utils/money';

interface DashboardRecurringCardProps {
  recurringSummary?: DashboardRecurringSummary;
}

export function DashboardRecurringCard({ recurringSummary }: DashboardRecurringCardProps) {
  if (!recurringSummary) return null;

  const currency = recurringSummary.currency || Currency.INR;

  return (
    <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-lg shadow-slate-200/50 dark:shadow-black/20 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <Repeat className="w-4 h-4 text-sky-400" />
          <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
            Recurring Commitments & Subscriptions
          </h3>
          <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-300 border border-sky-500/20">
            Scheduled Estimates
          </span>
        </div>
        <div className="flex items-center gap-4">
          <Link
            href="/recurring-transactions"
            className="inline-flex items-center gap-1 text-xs font-semibold text-sky-400 hover:text-sky-300"
          >
            Recurring
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
          <Link
            href="/subscriptions"
            className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400 hover:text-blue-600 dark:hover:text-blue-300"
          >
            Subscriptions
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
        <div>
          <span className="text-slate-400">Est. Monthly Commitments</span>
          <p className="mt-0.5 text-base font-bold text-white font-mono">
            {MoneyUtil.format(recurringSummary.monthlyRecurringCommitments, currency)}
          </p>
        </div>
        <div>
          <span className="text-slate-400">Upcoming Expenses (30d)</span>
          <p className="mt-0.5 text-base font-bold text-rose-300 font-mono">
            {MoneyUtil.format(recurringSummary.upcomingExpenses30Days, currency)}
          </p>
        </div>
        <div>
          <span className="text-slate-400">Upcoming Income (30d)</span>
          <p className="mt-0.5 text-base font-bold text-emerald-400 font-mono">
            {MoneyUtil.format(recurringSummary.upcomingIncome30Days, currency)}
          </p>
        </div>
        <div>
          <span className="text-slate-400">Active Subscriptions</span>
          <p className="mt-0.5 text-base font-bold text-white font-mono flex items-center gap-1.5">
            <CreditCard className="w-4 h-4 text-teal-400" />
            {recurringSummary.activeSubscriptionCount}
          </p>
        </div>
      </div>

      {(recurringSummary.nextUpcomingPayment || recurringSummary.dueForConfirmationCount > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-800/80 text-xs">
          {recurringSummary.nextUpcomingPayment ? (
            <div className="flex items-center gap-2 text-slate-300">
              <CalendarClock className="w-3.5 h-3.5 text-sky-400" />
              <span>
                Next scheduled:{' '}
                <strong className="text-white">{recurringSummary.nextUpcomingPayment.name}</strong> (
                {MoneyUtil.format(
                  recurringSummary.nextUpcomingPayment.amount,
                  recurringSummary.nextUpcomingPayment.currency
                )}
                {' • '}
                {recurringSummary.nextUpcomingPayment.type === TransactionType.INCOME ? 'Income' : 'Payment'} on{' '}
                {new Date(recurringSummary.nextUpcomingPayment.scheduledDate).toLocaleDateString('en-IN', {
                  day: 'numeric',
                  month: 'short',
                  timeZone: 'Asia/Kolkata',
                })}
                )
              </span>
            </div>
          ) : (
            <span className="text-slate-400">No upcoming payments scheduled in the next 30 days.</span>
          )}

          {recurringSummary.dueForConfirmationCount > 0 && (
            <Link
              href="/recurring-transactions"
              className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-300 border border-amber-500/20 hover:bg-amber-500/20"
            >
              {recurringSummary.dueForConfirmationCount} due for confirmation
            </Link>
          )}
        </div>
      )}
    </div>
  );
}

'use client';

import React from 'react';
import Link from 'next/link';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ArrowLeftRight,
  RotateCcw,
  Receipt,
  ArrowRight,
} from 'lucide-react';
import { RecentTransactionItem } from '@/services/dashboard-service';
import { MoneyUtil } from '@/lib/utils/money';
import { Currency, TransactionType } from '@/types/enums';

interface RecentTransactionsProps {
  transactions: RecentTransactionItem[];
}

export function RecentTransactions({ transactions }: RecentTransactionsProps) {
  const getTypeBadge = (type: TransactionType) => {
    switch (type) {
      case TransactionType.INCOME:
        return (
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
            <ArrowDownLeft className="w-3 h-3" /> Income
          </span>
        );
      case TransactionType.EXPENSE:
        return (
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-400 border border-rose-500/20">
            <ArrowUpRight className="w-3 h-3" /> Expense
          </span>
        );
      case TransactionType.REFUND:
        return (
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-teal-500/20">
            <RotateCcw className="w-3 h-3" /> Refund
          </span>
        );
      case TransactionType.TRANSFER:
        return (
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-400 border border-sky-500/20">
            <ArrowLeftRight className="w-3 h-3" /> Transfer
          </span>
        );
      default:
        return (
          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-800 text-slate-400">
            {type}
          </span>
        );
    }
  };

  const getAmountDisplay = (type: TransactionType, amount: string, currency: string) => {
    const formatted = MoneyUtil.format(amount, (currency as Currency) || Currency.INR);

    switch (type) {
      case TransactionType.INCOME:
        return <span className="text-emerald-400 font-semibold">+{formatted}</span>;
      case TransactionType.EXPENSE:
        return <span className="text-white font-semibold">-{formatted}</span>;
      case TransactionType.REFUND:
        return <span className="text-teal-400 font-semibold">+{formatted}</span>;
      case TransactionType.TRANSFER:
        return <span className="text-sky-300 font-medium">⇄ {formatted}</span>;
      default:
        return <span className="text-slate-200 font-medium">{formatted}</span>;
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-400">
          Recent Activity
        </h3>
        <Link
          href="/transactions"
          className="text-xs font-medium text-emerald-400 hover:text-blue-600 dark:hover:text-blue-300 flex items-center gap-1 transition-colors"
        >
          View All Transactions <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>

      {transactions.length === 0 ? (
        <div className="p-8 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-center">
          <Receipt className="w-8 h-8 text-slate-600 mx-auto mb-2" />
          <p className="text-xs text-slate-400">No transactions recorded yet.</p>
          <Link
            href="/transactions"
            className="mt-2 inline-block text-xs text-emerald-400 hover:underline font-medium"
          >
            Add a transaction or import statements
          </Link>
        </div>
      ) : (
        <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 overflow-hidden shadow-lg shadow-slate-200/50 dark:shadow-black/20 backdrop-blur-xl">
          <div className="divide-y divide-slate-800/60">
            {transactions.map((tx) => (
              <div
                key={tx.id}
                className="p-3.5 sm:px-4 flex items-center justify-between hover:bg-slate-800/30 transition-colors gap-3"
              >
                {/* Left: Type icon & details */}
                <div className="flex items-center gap-3 min-w-0">
                  <div className="shrink-0">{getTypeBadge(tx.type)}</div>
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-medium text-white truncate" title={tx.description}>
                      {tx.description}
                    </p>
                    <div className="flex items-center gap-2 text-[11px] text-slate-400 truncate mt-0.5">
                      <span>{tx.account.name}</span>
                      {tx.category && (
                        <>
                          <span>•</span>
                          <span
                            className="truncate"
                            style={{ color: tx.category.color || '#94a3b8' }}
                          >
                            {tx.category.name}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Right: Amount & Date */}
                <div className="text-right shrink-0">
                  <div className="text-xs sm:text-sm">
                    {getAmountDisplay(tx.type, tx.amount, tx.currency)}
                  </div>
                  <p className="text-[10px] text-slate-500 mt-0.5">{tx.transactionDate}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

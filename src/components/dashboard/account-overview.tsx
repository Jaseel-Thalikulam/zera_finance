'use client';

import React from 'react';
import Link from 'next/link';
import {
  Building2,
  Wallet,
  CreditCard,
  Banknote,
  ArrowRight,
} from 'lucide-react';
import { DashboardAccountItem } from '@/services/dashboard-service';
import { MoneyUtil } from '@/lib/utils/money';
import { AccountType, Currency } from '@/types/enums';

interface AccountOverviewProps {
  accounts: DashboardAccountItem[];
}

export function AccountOverview({ accounts }: AccountOverviewProps) {
  const getAccountIcon = (type: AccountType) => {
    switch (type) {
      case AccountType.BANK_ACCOUNT:
        return Building2;
      case AccountType.CREDIT_CARD:
        return CreditCard;
      case AccountType.CASH:
        return Banknote;
      case AccountType.DIGITAL_WALLET:
        return Wallet;
      default:
        return Wallet;
    }
  };

  const getAccountTypeLabel = (type: AccountType) => {
    switch (type) {
      case AccountType.BANK_ACCOUNT:
        return 'Bank Account';
      case AccountType.CREDIT_CARD:
        return 'Credit Card';
      case AccountType.CASH:
        return 'Cash';
      case AccountType.DIGITAL_WALLET:
        return 'Digital Wallet';
      default:
        return type;
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-400">
          Accounts ({accounts.length})
        </h3>
        <Link
          href="/accounts"
          className="text-xs font-medium text-emerald-400 hover:text-blue-600 dark:hover:text-blue-300 flex items-center gap-1 transition-colors"
        >
          Manage Accounts <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>

      {accounts.length === 0 ? (
        <div className="p-6 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-center">
          <Wallet className="w-8 h-8 text-slate-600 mx-auto mb-2" />
          <p className="text-xs text-slate-400">No active accounts found.</p>
          <Link
            href="/accounts"
            className="mt-2 inline-block text-xs text-emerald-400 hover:underline font-medium"
          >
            Create your first account
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {accounts.map((acc) => {
            const Icon = getAccountIcon(acc.accountType);
            return (
              <div
                key={acc.id}
                className="p-4 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 hover:border-slate-700/80 transition-all flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span
                      className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: acc.color ? `${acc.color}20` : '#10b98120',
                        color: acc.color || '#10b981',
                      }}
                    >
                      <Icon className="w-4 h-4" />
                    </span>
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                        acc.isLiability
                          ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                          : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                      }`}
                    >
                      {acc.isLiability ? 'Liability' : 'Asset'}
                    </span>
                  </div>

                  <h4 className="text-sm font-semibold text-white truncate" title={acc.name}>
                    {acc.name}
                  </h4>
                  <p className="text-[11px] text-slate-400 truncate">
                    {acc.institutionName || getAccountTypeLabel(acc.accountType)}
                    {acc.accountNumberMasked ? ` · ${acc.accountNumberMasked}` : ''}
                  </p>
                </div>

                <div className="mt-3 pt-2.5 border-t border-slate-800/60 flex items-baseline justify-between">
                  <span className="text-[10px] text-slate-500 uppercase">
                    {acc.isLiability ? 'Outstanding' : 'Balance'}
                  </span>
                  <span
                    className={`text-sm font-bold tracking-tight ${
                      acc.isLiability ? 'text-rose-400' : 'text-emerald-400'
                    }`}
                  >
                    {MoneyUtil.format(acc.currentBalance, acc.currency as Currency || Currency.INR)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

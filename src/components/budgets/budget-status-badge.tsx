'use client';

import React from 'react';
import { BudgetSpendingStatus } from '@/types/enums';

interface BudgetStatusBadgeProps {
  status: BudgetSpendingStatus;
}

const STATUS_STYLES: Record<
  BudgetSpendingStatus,
  { label: string; className: string }
> = {
  [BudgetSpendingStatus.UNDER_BUDGET]: {
    label: 'Under Budget',
    className: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
  },
  [BudgetSpendingStatus.APPROACHING_LIMIT]: {
    label: 'Approaching Limit',
    className: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
  },
  [BudgetSpendingStatus.BUDGET_EXHAUSTED]: {
    label: 'Budget Exhausted',
    className: 'bg-orange-500/10 text-orange-400 border-orange-500/20',
  },
  [BudgetSpendingStatus.OVER_BUDGET]: {
    label: 'Over Budget',
    className: 'bg-rose-500/10 text-rose-400 border-rose-500/20',
  },
};

export function BudgetStatusBadge({ status }: BudgetStatusBadgeProps) {
  const cfg = STATUS_STYLES[status] || STATUS_STYLES[BudgetSpendingStatus.UNDER_BUDGET];

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${cfg.className}`}
    >
      {cfg.label}
    </span>
  );
}

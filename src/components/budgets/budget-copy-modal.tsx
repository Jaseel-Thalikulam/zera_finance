'use client';

import React, { useState } from 'react';
import { Copy, X, AlertCircle } from 'lucide-react';
import { BudgetSummaryData } from '@/types/budget';
import { CustomSelect } from '@/components/ui/CustomSelect';

interface BudgetCopyModalProps {
  isOpen: boolean;
  onClose: () => void;
  sourceBudget: BudgetSummaryData | null;
  onCopied: (newBudget: BudgetSummaryData) => void;
  defaultTargetYear: number;
  defaultTargetMonth: number;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function BudgetCopyModal({
  isOpen,
  onClose,
  sourceBudget,
  onCopied,
  defaultTargetYear,
  defaultTargetMonth,
}: BudgetCopyModalProps) {
  const [targetYear, setTargetYear] = useState(defaultTargetYear);
  const [targetMonth, setTargetMonth] = useState(defaultTargetMonth);
  const [includeRolloverConfig, setIncludeRolloverConfig] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen || !sourceBudget) return null;

  const handleCopy = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      const res = await fetch(`/api/v1/budgets/${sourceBudget.id}/copy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetYear,
          targetMonth,
          includeRolloverConfig,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || 'Failed to copy budget.');
      }

      onCopied(json.data.budget);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to copy budget.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/35 dark:bg-black/60 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <Copy className="w-4 h-4 text-emerald-400" />
            <h2 className="text-base font-bold text-white">Copy Budget to Month</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleCopy} className="p-5 space-y-4">
          {error && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          <p className="text-xs text-slate-400">
            Copying allocations and limits from{' '}
            <strong className="text-white">{sourceBudget.name}</strong>.
          </p>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Target Month</label>
              <CustomSelect
                value={targetMonth}
                onChange={(e) => setTargetMonth(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white"
              >
                {MONTH_NAMES.map((m, idx) => (
                  <option key={m} value={idx + 1}>
                    {m}
                  </option>
                ))}
              </CustomSelect>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Target Year</label>
              <input
                type="number"
                min={2000}
                max={2100}
                value={targetYear}
                onChange={(e) => setTargetYear(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white"
                required
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={includeRolloverConfig}
              onChange={(e) => setIncludeRolloverConfig(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-blue-600"
            />
            Copy rollover settings
          </label>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-50"
            >
              {isSubmitting ? 'Copying...' : 'Copy Budget'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

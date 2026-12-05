'use client';

import React, { useState } from 'react';
import { Calendar, RefreshCw } from 'lucide-react';
import { DashboardPeriod } from '@/lib/validators/dashboard.validator';

interface DashboardFilterBarProps {
  selectedPeriod: DashboardPeriod;
  customStartDate?: string;
  customEndDate?: string;
  onPeriodChange: (period: DashboardPeriod, customStart?: string, customEnd?: string) => void;
  onRefresh: () => void;
  isLoading?: boolean;
}

const PERIOD_OPTIONS: Array<{ key: DashboardPeriod; label: string }> = [
  { key: DashboardPeriod.CURRENT_MONTH, label: 'Current Month' },
  { key: DashboardPeriod.PREVIOUS_MONTH, label: 'Previous Month' },
  { key: DashboardPeriod.LAST_3_MONTHS, label: 'Last 3M' },
  { key: DashboardPeriod.LAST_6_MONTHS, label: 'Last 6M' },
  { key: DashboardPeriod.LAST_12_MONTHS, label: 'Last 12M' },
  { key: DashboardPeriod.CUSTOM, label: 'Custom' },
];

export function DashboardFilterBar({
  selectedPeriod,
  customStartDate,
  customEndDate,
  onPeriodChange,
  onRefresh,
  isLoading,
}: DashboardFilterBarProps) {
  const [showCustomPicker, setShowCustomPicker] = useState(selectedPeriod === DashboardPeriod.CUSTOM);
  const [startInput, setStartInput] = useState(customStartDate || '');
  const [endInput, setEndInput] = useState(customEndDate || '');

  const handleSelectPeriod = (period: DashboardPeriod) => {
    if (period === DashboardPeriod.CUSTOM) {
      setShowCustomPicker(true);
      return;
    }
    setShowCustomPicker(false);
    onPeriodChange(period);
  };

  const handleApplyCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (startInput && endInput) {
      onPeriodChange(DashboardPeriod.CUSTOM, startInput, endInput);
    }
  };

  return (
    <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          {/* Period Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 max-w-full min-w-0">
              {PERIOD_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => handleSelectPeriod(opt.key)}
              className={`min-h-[40px] sm:min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${selectedPeriod === opt.key
                    ? 'bg-blue-600 text-white border border-blue-600 dark:bg-blue-500/20 dark:text-blue-300 dark:border-blue-500/40 shadow-xs'
                    : 'bg-white dark:bg-slate-900/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 border border-slate-200 dark:border-slate-800'
                    }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Refresh Button */}
            <button
              type="button"
              onClick={onRefresh}
              disabled={isLoading}
              aria-label="Refresh dashboard data"
              className="min-w-[40px] min-h-[40px] sm:min-w-[36px] sm:min-h-[36px] p-2 rounded-xl bg-white dark:bg-slate-900/60 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 transition-colors disabled:opacity-50 flex items-center justify-center shrink-0 cursor-pointer"
              title="Refresh dashboard data"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin text-blue-600 dark:text-blue-400' : ''}`} />
            </button>
          </div>

          {/* Custom Date Range Picker */}
          {showCustomPicker && (
            <form
              onSubmit={handleApplyCustom}
              className="p-3.5 rounded-xl bg-white dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3 text-xs"
            >
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <span className="font-medium text-slate-700 dark:text-slate-300">Custom Date Range:</span>
              </div>
                <div className="grid grid-cols-1 sm:flex sm:items-center gap-2 w-full sm:w-auto">
                  <label htmlFor="custom-start-date" className="sr-only">Start Date</label>
                  <input
                    id="custom-start-date"
                    type="date"
                    value={startInput}
                    onChange={(e) => setStartInput(e.target.value)}
                    required
                    className="min-h-[42px] sm:min-h-[34px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-slate-200 focus:border-blue-500 focus:outline-none"
                  />
                  <span className="text-slate-500 hidden sm:inline">to</span>
                  <label htmlFor="custom-end-date" className="sr-only">End Date</label>
                  <input
                    id="custom-end-date"
                    type="date"
                    value={endInput}
                    onChange={(e) => setEndInput(e.target.value)}
                    required
                    className="min-h-[42px] sm:min-h-[34px] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-slate-200 focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="min-h-[42px] sm:min-h-[34px] px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold transition-colors cursor-pointer"
                >
                  Apply Range
                </button>
            </form>
          )}
        </div>
        );
}

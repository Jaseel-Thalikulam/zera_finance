'use client';

import React, { useSyncExternalStore } from 'react';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
} from 'recharts';
import { CategoryExpenseBreakdownItem } from '@/services/dashboard-service';
import { MoneyUtil } from '@/lib/utils/money';
import { Currency } from '@/types/enums';
import { PieChart as PieIcon } from 'lucide-react';

interface ExpenseBreakdownChartProps {
  items: CategoryExpenseBreakdownItem[];
  totalExpenses: string;
  view: 'monthly' | 'yearly';
  onViewChange: (view: 'monthly' | 'yearly') => void;
}

const DEFAULT_COLORS = [
  '#10b981', '#3b82f6', '#f59e0b', '#ec4899', '#8b5cf6',
  '#06b6d4', '#f97316', '#64748b', '#14b8a6', '#e11d48',
];

const emptySubscribe = () => () => { };

function CustomPieTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: { name: string; value: number; percentage: number; color: string } }>;
}) {
  if (active && payload && payload.length) {
    const data = payload[0].payload;
    return (
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-2.5 rounded-xl shadow-2xl backdrop-blur-md text-xs space-y-1 min-w-[140px]">
        <div className="flex items-center gap-1.5 font-semibold text-white">
          <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: data.color }} />
          {data.name}
        </div>
        <div className="flex items-center justify-between text-slate-300">
          <span>Amount:</span>
          <span className="font-medium text-white">{MoneyUtil.format(data.value, Currency.INR)}</span>
        </div>
        <div className="flex items-center justify-between text-slate-400">
          <span>Share:</span>
          <span className="font-medium text-emerald-400">{data.percentage}%</span>
        </div>
      </div>
    );
  }
  return null;
}

export function ExpenseBreakdownChart({
  items,
  totalExpenses,
  view,
  onViewChange,
}: ExpenseBreakdownChartProps) {
  const isMounted = useSyncExternalStore(emptySubscribe, () => true, () => false);

  const hasData = items.length > 0 && Number(totalExpenses) > 0;

  const chartData = items.slice(0, 8).map((item, idx) => ({
    name: item.categoryName,
    value: Number(item.netAmount),
    percentage: item.percentage,
    color: item.color || DEFAULT_COLORS[idx % DEFAULT_COLORS.length],
  }));

  // Group remainder into "Other" if > 8 categories
  if (items.length > 8) {
    const otherItems = items.slice(8);
    const otherTotal = otherItems.reduce((acc, curr) => acc + Number(curr.netAmount), 0);
    const otherPercentage = items.length > 0 ? Number(((otherTotal / Number(totalExpenses)) * 100).toFixed(1)) : 0;
    chartData.push({
      name: 'Other Categories',
      value: otherTotal,
      percentage: otherPercentage,
      color: '#64748b',
    });
  }

  return (
    <div className="space-y-4">
      {/* View Switcher: Monthly vs Yearly */}
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Spending Breakdown
        </span>
        <div className="inline-flex rounded-lg bg-slate-50 dark:bg-slate-950 p-0.5 border border-slate-200 dark:border-slate-800 text-xs">
          <button
            type="button"
            onClick={() => onViewChange('monthly')}
            className={`px-2.5 py-1 rounded-md font-medium transition-colors ${view === 'monthly'
              ? 'bg-slate-800 text-white shadow'
              : 'text-slate-400 hover:text-slate-200'
              }`}
          >
            Period
          </button>
          <button
            type="button"
            onClick={() => onViewChange('yearly')}
            className={`px-2.5 py-1 rounded-md font-medium transition-colors ${view === 'yearly'
              ? 'bg-slate-800 text-white shadow'
              : 'text-slate-400 hover:text-slate-200'
              }`}
          >
            Financial Year
          </button>
        </div>
      </div>

      {!isMounted ? (
        <div className="h-64 w-full flex items-center justify-center bg-slate-50 dark:bg-slate-900/50 rounded-xl animate-pulse">
          <span className="text-xs text-slate-500">Loading breakdown...</span>
        </div>
      ) : !hasData ? (
        <div className="h-64 w-full flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 rounded-xl text-center p-6">
          <PieIcon className="w-10 h-10 text-slate-600 mb-2.5" />
          <h4 className="text-sm font-semibold text-slate-300">No Expenses Recorded</h4>
          <p className="text-xs text-slate-500 max-w-xs mt-1">
            Zero expenses found in this {view === 'yearly' ? 'financial year' : 'period'}.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
          {/* Donut Chart */}
          <div className="sm:col-span-6 h-56 relative flex items-center justify-center">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Tooltip content={<CustomPieTooltip />} />
                <Pie
                  data={chartData}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={55}
                  outerRadius={75}
                  paddingAngle={2}
                >
                  {chartData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.color} stroke="var(--bg-surface)" strokeWidth={2} />
                  ))}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
            {/* Center Total Overlay */}
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center">
              <span className="text-[10px] uppercase font-semibold text-slate-500">Total Spent</span>
              <span className="text-sm font-bold text-white tracking-tight">
                {MoneyUtil.format(totalExpenses, Currency.INR)}
              </span>
            </div>
          </div>

          {/* Category List with Badges */}
          <div className="sm:col-span-6 space-y-2 max-h-56 overflow-y-auto pr-1">
            {chartData.map((item, idx) => (
              <div
                key={`cat-item-${idx}`}
                className="flex items-center justify-between text-xs py-1 px-2 rounded-lg bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 hover:border-slate-700 transition-colors"
              >
                <div className="flex items-center gap-2 truncate pr-2">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
                  <span className="text-slate-300 truncate font-medium">{item.name}</span>
                </div>
                <div className="text-right shrink-0">
                  <span className="font-semibold text-white block">
                    {MoneyUtil.format(item.value, Currency.INR)}
                  </span>
                  <span className="text-[10px] text-slate-400">{item.percentage}%</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

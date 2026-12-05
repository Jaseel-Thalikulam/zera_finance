'use client';

import React, { useSyncExternalStore } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
} from 'recharts';
import { MonthlyCashFlowTrend } from '@/services/dashboard-service';
import { MoneyUtil } from '@/lib/utils/money';
import { Currency } from '@/types/enums';
import { BarChart3 } from 'lucide-react';

interface IncomeVsExpensesChartProps {
  data: MonthlyCashFlowTrend[];
}

const emptySubscribe = () => () => { };

interface TooltipItem {
  name: string;
  value: number;
  color: string;
}

function CustomBarTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: Array<{ name: string; value: number; color: string }>;
  label?: string;
}) {
  if (active && payload && payload.length) {
    return (
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-3 rounded-xl shadow-2xl backdrop-blur-md text-xs space-y-1.5 min-w-[160px]">
        <p className="font-semibold text-white border-b border-slate-800 pb-1">{label}</p>
        {payload.map((entry: TooltipItem, index: number) => (
          <div key={`item-${index}`} className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-1.5 text-slate-400">
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: entry.color }} />
              {entry.name}:
            </span>
            <span className="font-medium text-white">
              {MoneyUtil.format(entry.value, Currency.INR)}
            </span>
          </div>
        ))}
      </div>
    );
  }
  return null;
}

export function IncomeVsExpensesChart({ data }: IncomeVsExpensesChartProps) {
  const isMounted = useSyncExternalStore(emptySubscribe, () => true, () => false);

  const chartData = data.map((item) => ({
    name: item.monthLabel,
    Income: Number(item.income),
    Expenses: Number(item.expenses),
    NetFlow: Number(item.netCashFlow),
  }));

  const hasData = chartData.some((d) => d.Income > 0 || d.Expenses > 0);

  if (!isMounted) {
    return (
      <div className="h-72 w-full flex items-center justify-center bg-slate-50 dark:bg-slate-900/50 rounded-xl animate-pulse">
        <span className="text-xs text-slate-500">Loading chart...</span>
      </div>
    );
  }

  if (!hasData) {
    return (
      <div className="h-72 w-full flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 rounded-xl text-center p-6">
        <BarChart3 className="w-10 h-10 text-slate-600 mb-2.5" />
        <h4 className="text-sm font-semibold text-slate-300">No Cash Flow Data</h4>
        <p className="text-xs text-slate-500 max-w-sm mt-1">
          No income or expense transactions recorded in this period. Add transactions or import a bank statement to view trends.
        </p>
      </div>
    );
  }

  const formatYAxis = (val: number) => {
    if (val >= 10000000) return `₹${(val / 10000000).toFixed(1)}Cr`;
    if (val >= 100000) return `₹${(val / 100000).toFixed(1)}L`;
    if (val >= 1000) return `₹${(val / 1000).toFixed(0)}k`;
    return `₹${val}`;
  };

  return (
      <div className="w-full h-60 sm:h-72">
        <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 10, right: 6, left: -16, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
              <XAxis
                dataKey="name"
                stroke="#64748b"
                fontSize={11}
                tickLine={false}
                axisLine={{ stroke: '#334155' }}
              />
              <YAxis
                stroke="#64748b"
                fontSize={11}
                tickLine={false}
                axisLine={{ stroke: '#334155' }}
                tickFormatter={formatYAxis}
              />
              <Tooltip content={<CustomBarTooltip />} />
              <Legend
                verticalAlign="top"
                align="right"
                iconType="circle"
                wrapperStyle={{ paddingBottom: 12, fontSize: 11 }}
              />
              <Bar dataKey="Income" name="Income" fill="#10b981" radius={[4, 4, 0, 0]} barSize={18} />
              <Bar dataKey="Expenses" name="Expenses" fill="#f43f5e" radius={[4, 4, 0, 0]} barSize={18} />
            </BarChart>
        </ResponsiveContainer>
      </div>
      );
}

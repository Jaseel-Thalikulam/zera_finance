'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { AlertCircle, RefreshCw, Plus, Bot, FileSpreadsheet, Target } from 'lucide-react';
import { DashboardOverviewData } from '@/services/dashboard-service';
import { DashboardPeriod } from '@/lib/validators/dashboard.validator';
import { FinancialSummaryCards } from '@/components/dashboard/financial-summary-cards';
import { DashboardBudgetCard } from '@/components/dashboard/dashboard-budget-card';
import { DashboardRecurringCard } from '@/components/dashboard/dashboard-recurring-card';
import { DashboardLiabilityCard } from '@/components/dashboard/dashboard-liability-card';
import { DashboardNetWorthCard } from '@/components/dashboard/dashboard-net-worth-card';
import { DashboardGoalsCard } from '@/components/dashboard/dashboard-goals-card';
import { IncomeVsExpensesChart } from '@/components/dashboard/income-vs-expenses-chart';
import { ExpenseBreakdownChart } from '@/components/dashboard/expense-breakdown-chart';
import { AccountOverview } from '@/components/dashboard/account-overview';
import { RecentTransactions } from '@/components/dashboard/recent-transactions';
import { FinancialTrends } from '@/components/dashboard/financial-trends';
import { DashboardFilterBar } from '@/components/dashboard/dashboard-filter-bar';

export default function DashboardPage() {
  const [data, setData] = useState<DashboardOverviewData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filter state
  const [selectedPeriod, setSelectedPeriod] = useState<DashboardPeriod>(DashboardPeriod.CURRENT_MONTH);
  const [customStart, setCustomStart] = useState<string | undefined>();
  const [customEnd, setCustomEnd] = useState<string | undefined>();
  const [categoryView, setCategoryView] = useState<'monthly' | 'yearly'>('monthly');
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let ignore = false;

    async function loadData() {
      try {
        const params = new URLSearchParams();
        params.set('period', selectedPeriod);
        if (selectedPeriod === DashboardPeriod.CUSTOM && customStart && customEnd) {
          params.set('startDate', customStart);
          params.set('endDate', customEnd);
        }
        params.set('categoryView', categoryView);
        params.set('trendMonths', '6');

        const res = await fetch(`/api/v1/dashboard/overview?${params.toString()}`);
        const json = await res.json();

        if (!ignore) {
          if (!res.ok || !json.success) {
            throw new Error(json?.error?.message || 'Failed to load dashboard overview data.');
          }
          setData(json.data);
          setError(null);
        }
      } catch (err: unknown) {
        if (!ignore) {
          setError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (!ignore) {
          setIsLoading(false);
        }
      }
    }

    loadData();

    return () => {
      ignore = true;
    };
  }, [selectedPeriod, customStart, customEnd, categoryView, refreshKey]);

  const handlePeriodChange = (period: DashboardPeriod, start?: string, end?: string) => {
    setIsLoading(true);
    setSelectedPeriod(period);
    setCustomStart(start);
    setCustomEnd(end);
  };

  const handleRefresh = () => {
    setIsLoading(true);
    setRefreshKey((k) => k + 1);
  };

  return (
    <div className="px-3.5 py-4 sm:p-6 lg:p-8 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:pb-8 max-w-7xl mx-auto w-full min-w-0 space-y-6 sm:space-y-8">
      {/* Top Header & Filters */}
      <div className="flex flex-col gap-4 border-b border-slate-200 dark:border-slate-800 pb-5 sm:pb-6">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                Financial Dashboard
              </h1>
              {data?.period?.label && (
                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30">
                  {data.period.label}
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1">
              Available balance, net worth, monthly cash flow, and upcoming commitments
            </p>
          </div>

          {/* Mobile & Desktop Quick Shortcuts */}
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
            <Link
              href="/transactions?action=new"
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors shadow-xs"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Add Entry</span>
            </Link>
            <Link
              href="/assistant"
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
            >
              <Bot className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>Ask Zera</span>
            </Link>
            <Link
              href="/budgets"
              className="min-h-[44px] px-3 py-2 rounded-xl bg-white dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
            >
              <Target className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>Budgets</span>
            </Link>
            <Link
              href="/imports"
              className="min-h-[44px] px-3 py-2 rounded-xl bg-white dark:bg-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
            >
              <FileSpreadsheet className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
              <span>Import</span>
            </Link>
          </div>
        </div>

        {/* Filter Toolbar */}
        <DashboardFilterBar
          selectedPeriod={selectedPeriod}
          customStartDate={customStart}
          customEndDate={customEnd}
          onPeriodChange={handlePeriodChange}
          onRefresh={handleRefresh}
          isLoading={isLoading}
        />
      </div>

      {/* Error Banner with Retry */}
      {error && (
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs sm:text-sm flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <AlertCircle className="w-5 h-5 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={handleRefresh}
            className="px-3 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 font-medium shrink-0 flex items-center gap-1.5 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Retry
          </button>
        </div>
      )}

      {/* Loading Skeleton */}
      {isLoading && !data && (
        <div className="space-y-6 animate-pulse">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[...Array(6)].map((_, i) => (
              <div key={i} className="h-32 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800" />
            ))}
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 h-80 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800" />
            <div className="lg:col-span-5 h-80 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800" />
          </div>
          <div className="h-44 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800" />
          <div className="h-64 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800" />
        </div>
      )}

      {/* Main Content */}
      {data && (
        <div className="space-y-8">
          {/* 1. Summary Cards */}
          <FinancialSummaryCards
            summary={data.financialSummary}
            periodLabel={data.period.label}
          />

          {/* 1A. Comprehensive Net Worth */}
          <DashboardNetWorthCard netWorthSummary={data.netWorthSummary} />

          {/* 1B. Current Month Budget Summary */}
          <DashboardBudgetCard budgetSummary={data.budgetSummary} />

          {/* 1C. Recurring & Subscriptions Summary */}
          <DashboardRecurringCard recurringSummary={data.recurringSummary} />

          {/* 1D. Loans, EMIs & Credit Utilization */}
          <DashboardLiabilityCard liabilitySummary={data.liabilitySummary} />

          {/* 1E. Financial Goals & Planning */}
          <DashboardGoalsCard goalsSummary={data.goalsSummary} />

          {/* 2. Charts Row: Income vs Expenses & Expense Breakdown */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6">
            {/* Income vs Expenses Bar Chart */}
            <div className="lg:col-span-7 p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-xs">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-xs sm:text-sm font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Income vs Expenses
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Monthly cash flow comparison (contra-refund adjusted)
                  </p>
                </div>
              </div>
              <IncomeVsExpensesChart data={data.cashFlowTrends} />
            </div>

            {/* Expense Breakdown Donut Chart */}
            <div className="lg:col-span-5 p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-xs">
              <ExpenseBreakdownChart
                items={data.categoryBreakdown.items}
                totalExpenses={data.categoryBreakdown.totalExpenses}
                view={categoryView}
                onViewChange={(v) => {
                  setIsLoading(true);
                  setCategoryView(v);
                }}
              />
            </div>
          </div>

          {/* 3. Account Overview */}
          <AccountOverview accounts={data.accounts} />

          {/* 4. Recent Transactions */}
          <RecentTransactions transactions={data.recentTransactions} />

          {/* 5. Historical Trends */}
          <FinancialTrends trends={data.cashFlowTrends} />
        </div>
      )}
    </div>
  );
}

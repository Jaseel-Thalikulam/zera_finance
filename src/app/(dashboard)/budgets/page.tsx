'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  Plus,
  Edit3,
  Copy,
  Archive,
  AlertCircle,
  Target,
  RefreshCw,
} from 'lucide-react';
import { BudgetStatus } from '@/types/enums';
import { BudgetListItem, BudgetSummaryData } from '@/types/budget';
import { BudgetOverviewCards } from '@/components/budgets/budget-overview-cards';
import { BudgetCategoryCards } from '@/components/budgets/budget-category-cards';
import { BudgetPacePanel } from '@/components/budgets/budget-pace-panel';
import { BudgetHistoryList } from '@/components/budgets/budget-history-list';
import {
  BudgetFormModal,
  ExpenseCategoryOption,
} from '@/components/budgets/budget-form-modal';
import { BudgetCopyModal } from '@/components/budgets/budget-copy-modal';

export default function BudgetsPage() {
  const [budgets, setBudgets] = useState<BudgetListItem[]>([]);
  const [selectedBudget, setSelectedBudget] = useState<BudgetSummaryData | null>(null);
  const [categories, setCategories] = useState<ExpenseCategoryOption[]>([]);

  const [isLoadingList, setIsLoadingList] = useState(true);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingBudget, setEditingBudget] = useState<BudgetSummaryData | null>(null);
  const [showCopyModal, setShowCopyModal] = useState(false);
  const [confirmArchiveId, setConfirmArchiveId] = useState<string | null>(null);
  const [isArchiving, setIsArchiving] = useState(false);

  const [defaultYearMonth, setDefaultYearMonth] = useState({ year: 2026, month: 1 });

  const openCreateModal = () => {
    const now = new Date();
    setDefaultYearMonth({ year: now.getFullYear(), month: now.getMonth() + 1 });
    setShowCreateModal(true);
  };

  const loadBudgetDetail = useCallback(async (budgetId: string, showSpinner = true) => {
    if (showSpinner) setIsLoadingDetail(true);
    try {
      const res = await fetch(`/api/v1/budgets/${budgetId}`);
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || 'Failed to load budget details.');
      }
      setSelectedBudget(json.data.budget);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load budget details.');
    } finally {
      setIsLoadingDetail(false);
    }
  }, []);

  const fetchAllData = useCallback(async (preferredId?: string) => {
    try {
      const [budgetsRes, catsRes] = await Promise.all([
        fetch('/api/v1/budgets?limit=24'),
        fetch('/api/v1/categories'),
      ]);

      const budgetsJson = await budgetsRes.json();
      const catsJson = await catsRes.json();

      if (!budgetsRes.ok || !budgetsJson.success) {
        throw new Error(budgetsJson?.error?.message || 'Failed to fetch budgets.');
      }

      const list: BudgetListItem[] = budgetsJson.data.budgets || [];
      setBudgets(list);

      if (catsRes.ok && catsJson.success) {
        setCategories(catsJson.data.categories || []);
      }

      if (list.length > 0) {
        const targetId =
          preferredId && list.some((b) => b.id === preferredId)
            ? preferredId
            : list[0].id;
        await loadBudgetDetail(targetId, false);
      } else {
        setSelectedBudget(null);
      }
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load budgets.');
    } finally {
      setIsLoadingList(false);
    }
  }, [loadBudgetDetail]);

  const loadAll = useCallback(
    async (preferredId?: string) => {
      setIsLoadingList(true);
      setError(null);
      await fetchAllData(preferredId);
    },
    [fetchAllData]
  );

  useEffect(() => {
    let cancelled = false;
    async function init() {
      if (!cancelled) {
        await fetchAllData();
      }
    }
    init();
    return () => {
      cancelled = true;
    };
  }, [fetchAllData]);

  const handleArchiveConfirm = async () => {
    if (!confirmArchiveId) return;
    setIsArchiving(true);
    try {
      const res = await fetch(`/api/v1/budgets/${confirmArchiveId}`, {
        method: 'DELETE',
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || 'Failed to archive budget.');
      }
      setConfirmArchiveId(null);
      await loadAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to archive budget.');
    } finally {
      setIsArchiving(false);
    }
  };

  const nextMonthDefaults = (() => {
    const baseYear = selectedBudget?.year ?? defaultYearMonth.year;
    const baseMonth = selectedBudget?.month ?? defaultYearMonth.month;
    return baseMonth === 12
      ? { year: baseYear + 1, month: 1 }
      : { year: baseYear, month: baseMonth + 1 };
  })();

  return (
    <div className="px-3.5 py-4 sm:p-6 lg:p-8 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:pb-8 max-w-7xl mx-auto w-full min-w-0 space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-slate-800 pb-6">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
              Budgets & Monthly Planning
            </h1>
            {selectedBudget && (
              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                {selectedBudget.financialYearLabel}
              </span>
            )}
          </div>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Plan monthly limits, allocate expense categories, track rollovers, and monitor spending pace
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => loadAll(selectedBudget?.id)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-white hover:bg-slate-800"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoadingList || isLoadingDetail ? 'animate-spin' : ''}`} />
            Refresh
          </button>

          {selectedBudget && selectedBudget.status === BudgetStatus.ACTIVE && (
            <>
              <button
                type="button"
                onClick={() => setShowCopyModal(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-800"
              >
                <Copy className="w-3.5 h-3.5 text-sky-400" />
                Copy to Month
              </button>

              <button
                type="button"
                onClick={() => setEditingBudget(selectedBudget)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-800"
              >
                <Edit3 className="w-3.5 h-3.5 text-amber-400" />
                Edit Budget
              </button>

              <button
                type="button"
                onClick={() => setConfirmArchiveId(selectedBudget.id)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500/10 border border-rose-500/20 text-xs font-semibold text-rose-300 hover:bg-rose-500/20"
              >
                <Archive className="w-3.5 h-3.5" />
                Archive
              </button>
            </>
          )}

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-lg shadow-blue-600/20"
          >
            <Plus className="w-4 h-4" />
            New Budget
          </button>
        </div>
      </div>

      {/* Error Banner */}
      {error && (
        <div className="flex items-center justify-between p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => loadAll(selectedBudget?.id)}
            className="px-3 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 font-semibold"
          >
            Retry
          </button>
        </div>
      )}

      {/* Loading Skeleton */}
      {isLoadingList && !selectedBudget && (
        <div className="space-y-6 animate-pulse">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[...Array(6)].map((_, i) => (
              <div key={i} className="h-28 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800" />
            ))}
          </div>
          <div className="h-44 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800" />
        </div>
      )}

      {/* Empty State */}
      {!isLoadingList && budgets.length === 0 && (
        <div className="p-12 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-blue-50 border border-blue-200 dark:bg-blue-500/15 dark:border-blue-500/30 flex items-center justify-center mx-auto">
              <Target className="w-6 h-6 text-blue-600 dark:text-blue-400" />
            </div>
            <div className="max-w-md mx-auto">
              <h2 className="text-lg font-bold text-white">Plan Your Monthly Spending</h2>
              <p className="text-xs text-slate-400 mt-1.5">
                Create your first monthly budget to set an overall spending cap, allocate limits across
                expense categories, and track your real-time spending pace.
              </p>
            </div>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
            >
              <Plus className="w-4 h-4" />
              Create First Budget
            </button>
          </div>
      )}

          {/* Selected Budget View */}
          {selectedBudget && (
            <div className="space-y-8">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold text-white">{selectedBudget.name}</h2>
                  <p className="text-xs text-slate-400">
                    Asia/Kolkata (IST) Period • Rollover:{' '}
                    {selectedBudget.rolloverConfig.enabled ? 'Enabled' : 'Disabled'}
                    {selectedBudget.status === BudgetStatus.ARCHIVED && ' • Archived (Read-Only)'}
                  </p>
                </div>
              </div>

              <BudgetOverviewCards budget={selectedBudget} />

              <BudgetPacePanel pace={selectedBudget.pace} currency={selectedBudget.currency} />

              <BudgetCategoryCards
                categories={selectedBudget.categories}
                currency={selectedBudget.currency}
                unallocatedSpending={selectedBudget.unallocatedSpending}
              />
            </div>
          )}

          {/* Historical & Period Comparison Table */}
          <BudgetHistoryList
            budgets={budgets}
            selectedBudgetId={selectedBudget?.id}
            onSelectBudget={(id) => loadBudgetDetail(id)}
          />

          {/* Create / Edit Modals */}
          {showCreateModal && (
            <BudgetFormModal
              isOpen={showCreateModal}
              onClose={() => setShowCreateModal(false)}
              onSaved={(saved) => loadAll(saved.id)}
              categories={categories}
              defaultYear={defaultYearMonth.year}
              defaultMonth={defaultYearMonth.month}
            />
          )}

          {editingBudget && (
            <BudgetFormModal
              isOpen={Boolean(editingBudget)}
              onClose={() => setEditingBudget(null)}
              onSaved={(saved) => loadAll(saved.id)}
              categories={categories}
              editingBudget={editingBudget}
              defaultYear={editingBudget.year}
              defaultMonth={editingBudget.month}
            />
          )}

          {showCopyModal && selectedBudget && (
            <BudgetCopyModal
              isOpen={showCopyModal}
              onClose={() => setShowCopyModal(false)}
              sourceBudget={selectedBudget}
              onCopied={(copied) => loadAll(copied.id)}
              defaultTargetYear={nextMonthDefaults.year}
              defaultTargetMonth={nextMonthDefaults.month}
            />
          )}

          {/* Archive Confirmation Modal */}
          {confirmArchiveId && (
            <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/35 dark:bg-black/60 backdrop-blur-sm p-0 sm:p-4">
              <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 space-y-4">
                <h3 className="text-base font-bold text-white">Archive Budget?</h3>
                <p className="text-xs text-slate-400">
                  Archiving preserves historical spending records while marking this budget as inactive.
                  You can still view it in your budget history.
                </p>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setConfirmArchiveId(null)}
                    className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-300 hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleArchiveConfirm}
                    disabled={isArchiving}
                    className="px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-bold disabled:opacity-50"
                  >
                    {isArchiving ? 'Archiving...' : 'Confirm Archive'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      );
}

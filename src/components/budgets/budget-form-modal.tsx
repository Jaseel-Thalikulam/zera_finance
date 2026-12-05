'use client';

import React, { useState, useMemo } from 'react';
import Decimal from 'decimal.js';
import { X, Plus, Trash2, AlertCircle, CheckCircle2 } from 'lucide-react';
import {
  BudgetRolloverOverspendPolicy,
  CategoryType,
  Currency,
} from '@/types/enums';
import { BudgetSummaryData } from '@/types/budget';
import { MoneyUtil } from '@/lib/utils/money';
import { CustomSelect } from '@/components/ui/CustomSelect';

export interface ExpenseCategoryOption {
  _id: string;
  name: string;
  type: CategoryType;
  parentId?: string | null;
  icon?: string;
  color?: string;
}

interface AllocationDraft {
  categoryId: string;
  limit: string;
  rolloverEnabled: boolean;
}

interface BudgetFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved: (budget: BudgetSummaryData) => void;
  categories: ExpenseCategoryOption[];
  editingBudget?: BudgetSummaryData | null;
  defaultYear: number;
  defaultMonth: number;
  defaultCurrency?: Currency;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function BudgetFormModal({
  isOpen,
  onClose,
  onSaved,
  categories,
  editingBudget,
  defaultYear,
  defaultMonth,
  defaultCurrency = Currency.INR,
}: BudgetFormModalProps) {
  const isEditing = Boolean(editingBudget);

  const [year, setYear] = useState<number>(editingBudget?.year ?? defaultYear);
  const [month, setMonth] = useState<number>(editingBudget?.month ?? defaultMonth);
  const [name, setName] = useState<string>(editingBudget?.name ?? '');
  const [currency, setCurrency] = useState<Currency>(editingBudget?.currency ?? defaultCurrency);
  const [overallLimit, setOverallLimit] = useState<string>(editingBudget?.overallLimit ?? '40000');
  const [allocations, setAllocations] = useState<AllocationDraft[]>(
    editingBudget?.categories.map((c) => ({
      categoryId: c.categoryId,
      limit: c.allocatedAmount,
      rolloverEnabled: c.rolloverEnabled,
    })) ?? []
  );

  const [rolloverEnabled, setRolloverEnabled] = useState<boolean>(
    editingBudget?.rolloverConfig.enabled ?? false
  );
  const [overspendPolicy, setOverspendPolicy] = useState<BudgetRolloverOverspendPolicy>(
    editingBudget?.rolloverConfig.overspendPolicy ?? BudgetRolloverOverspendPolicy.RESET_TO_ZERO
  );

  const [selectedNewCatId, setSelectedNewCatId] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const expenseCategories = useMemo(
    () => categories.filter((c) => c.type === CategoryType.EXPENSE),
    [categories]
  );

  const categoryMap = useMemo(() => {
    const map = new Map<string, ExpenseCategoryOption>();
    for (const c of expenseCategories) {
      map.set(c._id, c);
    }
    return map;
  }, [expenseCategories]);

  // Determine which category IDs conflict with already selected allocations (duplicates or parent-child)
  const conflictingCategoryIds = useMemo(() => {
    const selectedSet = new Set(allocations.map((a) => a.categoryId));
    const blocked = new Set<string>(selectedSet);

    for (const cat of expenseCategories) {
      // Check if an ancestor of cat is selected
      let cursor = cat.parentId ? categoryMap.get(cat.parentId) : undefined;
      while (cursor) {
        if (selectedSet.has(cursor._id)) {
          blocked.add(cat._id);
          break;
        }
        cursor = cursor.parentId ? categoryMap.get(cursor.parentId) : undefined;
      }

      // Check if any descendant of cat is selected
      if (selectedSet.has(cat._id) && cat.parentId) {
        let p = categoryMap.get(cat.parentId);
        while (p) {
          blocked.add(p._id);
          p = p.parentId ? categoryMap.get(p.parentId) : undefined;
        }
      }
    }

    return blocked;
  }, [allocations, expenseCategories, categoryMap]);

  const availableCategories = useMemo(
    () => expenseCategories.filter((c) => !conflictingCategoryIds.has(c._id)),
    [expenseCategories, conflictingCategoryIds]
  );

  const { totalAllocated, unallocated, exceedsLimit } = useMemo(() => {
    let sum = new Decimal(0);
    for (const a of allocations) {
      try {
        if (a.limit && Number(a.limit) >= 0) {
          sum = sum.plus(new Decimal(a.limit));
        }
      } catch {
        // Ignore transient typing
      }
    }

    let overall = new Decimal(0);
    try {
      if (overallLimit && Number(overallLimit) >= 0) {
        overall = new Decimal(overallLimit);
      }
    } catch {
      // Ignore transient typing
    }

    return {
      totalAllocated: sum,
      unallocated: overall.minus(sum),
      exceedsLimit: sum.greaterThan(overall),
    };
  }, [allocations, overallLimit]);

  if (!isOpen) return null;

  const handleAddAllocation = () => {
    if (!selectedNewCatId) return;
    setAllocations((prev) => [
      ...prev,
      { categoryId: selectedNewCatId, limit: '0', rolloverEnabled: true },
    ]);
    setSelectedNewCatId('');
    setError(null);
  };

  const handleRemoveAllocation = (catId: string) => {
    setAllocations((prev) => prev.filter((a) => a.categoryId !== catId));
  };

  const handleAllocationLimitChange = (catId: string, val: string) => {
    setAllocations((prev) =>
      prev.map((a) => (a.categoryId === catId ? { ...a, limit: val } : a))
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (exceedsLimit) {
      setError('Total category allocations cannot exceed the overall monthly budget limit.');
      return;
    }

    setIsSubmitting(true);
    try {
      const payload = isEditing
        ? {
            name: name.trim() || undefined,
            overallLimit,
            allocations: allocations.map((a) => ({
              categoryId: a.categoryId,
              limit: a.limit || '0',
              rolloverEnabled: a.rolloverEnabled,
            })),
            rolloverConfig: {
              enabled: rolloverEnabled,
              overspendPolicy,
              maxCarryoverPercent: null,
            },
            expectedVersion: editingBudget?.version,
          }
        : {
            name: name.trim() || undefined,
            currency,
            year,
            month,
            overallLimit,
            allocations: allocations.map((a) => ({
              categoryId: a.categoryId,
              limit: a.limit || '0',
              rolloverEnabled: a.rolloverEnabled,
            })),
            rolloverConfig: {
              enabled: rolloverEnabled,
              overspendPolicy,
              maxCarryoverPercent: null,
            },
          };

      const url = isEditing
        ? `/api/v1/budgets/${editingBudget!.id}`
        : '/api/v1/budgets';
      const method = isEditing ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();

      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || 'Failed to save budget.');
      }

      onSaved(json.data.budget);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'An unexpected error occurred.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/35 dark:bg-black/60 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden my-8">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
          <div>
            <h2 className="text-lg font-bold text-white">
              {isEditing ? 'Edit Monthly Budget' : 'Create Monthly Budget'}
            </h2>
            <p className="text-xs text-slate-400">
              {isEditing
                ? `Updating ${MONTH_NAMES[month - 1]} ${year} (${currency})`
                : 'Set an overall limit and allocate funds across expense categories'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-6 max-h-[75vh] overflow-y-auto">
          {error && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          {/* Step 1: Period & Overall Limit */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {!isEditing && (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Budget Month
                  </label>
                  <CustomSelect
                    value={month}
                    onChange={(e) => setMonth(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                  >
                    {MONTH_NAMES.map((mName, idx) => (
                      <option key={mName} value={idx + 1}>
                        {mName}
                      </option>
                    ))}
                  </CustomSelect>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Budget Year
                  </label>
                  <input
                    type="number"
                    min={2000}
                    max={2100}
                    value={year}
                    onChange={(e) => setYear(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                    required
                  />
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Budget Name (Optional)
              </label>
              <input
                type="text"
                placeholder={`${MONTH_NAMES[month - 1]} ${year} Budget`}
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={120}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Overall Spending Limit ({currency})
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={overallLimit}
                onChange={(e) => setOverallLimit(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white font-mono focus:outline-none focus:border-blue-600"
                required
              />
            </div>

            {!isEditing && (
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Currency
                </label>
                <CustomSelect
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as Currency)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                >
                  {Object.values(Currency).map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </CustomSelect>
              </div>
            )}
          </div>

          {/* Step 2: Category Allocations */}
          <div className="space-y-3 pt-2 border-t border-slate-800">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-white">Category Allocations</h3>
                <p className="text-[11px] text-slate-400">
                  Expense categories only. Parent & child categories cannot be combined to prevent double-counting.
                </p>
              </div>
            </div>

            {/* Add Category Control */}
            <div className="flex gap-2">
              <CustomSelect
                value={selectedNewCatId}
                onChange={(e) => setSelectedNewCatId(e.target.value)}
                className="flex-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
              >
                <option value="">Select an expense category to allocate...</option>
                {availableCategories.map((cat) => {
                  const parentName = cat.parentId ? categoryMap.get(cat.parentId)?.name : null;
                  return (
                    <option key={cat._id} value={cat._id}>
                      {parentName ? `${parentName} › ${cat.name}` : cat.name}
                    </option>
                  );
                })}
              </CustomSelect>
              <button
                type="button"
                onClick={handleAddAllocation}
                disabled={!selectedNewCatId}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30 text-xs font-semibold hover:bg-blue-100 dark:hover:bg-blue-500/25 disabled:opacity-40"
              >
                <Plus className="w-4 h-4" />
                Add
              </button>
            </div>

            {/* Allocated Items List */}
            {allocations.length > 0 && (
              <div className="space-y-2">
                {allocations.map((alloc) => {
                  const cat = categoryMap.get(alloc.categoryId);
                  return (
                    <div
                      key={alloc.categoryId}
                      className="flex items-center gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800"
                    >
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-semibold text-white truncate">
                          {cat?.name || 'Category'}
                        </p>
                      </div>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={alloc.limit}
                        onChange={(e) => handleAllocationLimitChange(alloc.categoryId, e.target.value)}
                        className="w-32 px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white font-mono text-right focus:outline-none focus:border-blue-600"
                        aria-label={`Limit for ${cat?.name || 'category'}`}
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveAllocation(alloc.categoryId)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10"
                        aria-label="Remove allocation"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Live Allocation Summary */}
            <div
              className={`flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-xl border text-xs ${
                exceedsLimit
                  ? 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                  : 'bg-slate-50 dark:bg-slate-950/70 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              <div className="flex items-center gap-2">
                {exceedsLimit ? (
                  <AlertCircle className="w-4 h-4 text-rose-400" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                )}
                <span>
                  Allocated:{' '}
                  <strong className="font-mono text-white">
                    {MoneyUtil.format(totalAllocated, currency)}
                  </strong>
                </span>
              </div>
              <span>
                {exceedsLimit ? 'Exceeds overall limit by ' : 'Unallocated buffer: '}
                <strong className={`font-mono ${exceedsLimit ? 'text-rose-400' : 'text-emerald-400'}`}>
                  {MoneyUtil.format(unallocated.abs(), currency)}
                </strong>
              </span>
            </div>
          </div>

          {/* Step 3: Rollover Configuration */}
          <div className="space-y-3 pt-2 border-t border-slate-800">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-white">Category Rollover</h3>
                <p className="text-[11px] text-slate-400">
                  Carry unused eligible category budget from consecutive prior months
                </p>
              </div>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rolloverEnabled}
                  onChange={(e) => setRolloverEnabled(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-blue-600 focus:ring-blue-500/30"
                />
                <span className="text-xs font-medium text-slate-200">Enable Rollover</span>
              </label>
            </div>

            {rolloverEnabled && (
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Overspending Treatment
                </label>
                <CustomSelect
                  value={overspendPolicy}
                  onChange={(e) => setOverspendPolicy(e.target.value as BudgetRolloverOverspendPolicy)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                >
                  <option value={BudgetRolloverOverspendPolicy.RESET_TO_ZERO}>
                    Reset overspending to ₹0 (only positive unused balance rolls over)
                  </option>
                  <option value={BudgetRolloverOverspendPolicy.DEDUCT_FROM_NEXT}>
                    Deduct overspending from next month&apos;s category limit
                  </option>
                </CustomSelect>
              </div>
            )}
          </div>

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || exceedsLimit}
              className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-50"
            >
              {isSubmitting ? 'Saving...' : isEditing ? 'Save Changes' : 'Create Budget'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

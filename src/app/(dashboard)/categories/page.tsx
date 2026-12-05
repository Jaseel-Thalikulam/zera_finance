'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Tag,
  Plus,
  Edit,
  Trash2,
  ChevronDown,
  ChevronRight,
  AlertCircle,
  X,
  RefreshCw,
} from 'lucide-react';
import { CategoryType } from '@/types/enums';
import { CustomSelect } from '@/components/ui/CustomSelect';

interface CategoryItem {
  _id: string;
  name: string;
  type: CategoryType;
  parentId?: string | null;
  icon: string;
  color: string;
  isDefault: boolean;
  isActive: boolean;
}

interface CategoryTreeNode extends CategoryItem {
  subcategories: CategoryItem[];
}

const COLOR_PRESETS = [
  '#10B981', // Emerald
  '#06B6D4', // Cyan
  '#3B82F6', // Blue
  '#6366F1', // Indigo
  '#8B5CF6', // Purple
  '#EC4899', // Pink
  '#F43F5E', // Rose
  '#EF4444', // Red
  '#F97316', // Orange
  '#F59E0B', // Amber
  '#EAB308', // Yellow
  '#14B8A6', // Teal
  '#64748B', // Slate
];

export default function CategoriesPage() {
  const [activeTab, setActiveTab] = useState<CategoryType>(CategoryType.EXPENSE);
  const [categoriesTree, setCategoriesTree] = useState<CategoryTreeNode[]>([]);
  const [flatCategories, setFlatCategories] = useState<CategoryItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Modals
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<CategoryItem | null>(null);

  // Expanded Tree Nodes
  const [expandedNodes, setExpandedNodes] = useState<Record<string, boolean>>({});

  // Form State
  const [formData, setFormData] = useState({
    name: '',
    type: CategoryType.EXPENSE,
    parentId: '',
    icon: 'tag',
    color: '#10B981',
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const fetchCategories = useCallback(async () => {
    try {
      const res = await fetch(`/api/v1/categories?type=${activeTab}`);
      const data = await res.json();
      if (data.success && data.data) {
        setCategoriesTree(data.data.tree || []);
        setFlatCategories(data.data.categories || []);

        // Default expand all parent nodes
        const expandedMap: Record<string, boolean> = {};
        (data.data.tree || []).forEach((n: CategoryTreeNode) => {
          expandedMap[n._id] = true;
        });
        setExpandedNodes(expandedMap);
      } else {
        setErrorMessage(data?.error?.message || 'Failed to fetch categories');
      }
    } catch {
      setErrorMessage('Network error fetching categories');
    } finally {
      setIsLoading(false);
    }
  }, [activeTab]);

  useEffect(() => {
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchCategories().then(() => {
      if (!active) return;
    });
    return () => {
      active = false;
    };
  }, [fetchCategories]);

  const toggleExpand = (id: string) => {
    setExpandedNodes((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  const handleOpenCreate = (parent?: CategoryItem) => {
    setFormData({
      name: '',
      type: activeTab,
      parentId: parent ? parent._id : '',
      icon: parent ? parent.icon : 'tag',
      color: parent ? parent.color : '#10B981',
    });
    setFormError(null);
    setIsCreateModalOpen(true);
  };

  const handleOpenEdit = (category: CategoryItem) => {
    setSelectedCategory(category);
    setFormData({
      name: category.name,
      type: category.type,
      parentId: category.parentId || '',
      icon: category.icon,
      color: category.color,
    });
    setFormError(null);
    setIsEditModalOpen(true);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setFormError(null);

    try {
      const res = await fetch('/api/v1/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...formData,
          parentId: formData.parentId || null,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        setFormError(data?.error?.message || 'Failed to create category');
        return;
      }

      setIsCreateModalOpen(false);
      fetchCategories();
    } catch {
      setFormError('Failed to communicate with WealthOS server.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCategory) return;
    setIsSubmitting(true);
    setFormError(null);

    try {
      const res = await fetch(`/api/v1/categories/${selectedCategory._id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: formData.name,
          color: formData.color,
          icon: formData.icon,
          parentId: formData.parentId || null,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        setFormError(data?.error?.message || 'Failed to update category');
        return;
      }

      setIsEditModalOpen(false);
      fetchCategories();
    } catch {
      setFormError('Failed to communicate with WealthOS server.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteCategory = async () => {
    if (!selectedCategory) return;
    setIsSubmitting(true);
    setFormError(null);

    try {
      const res = await fetch(`/api/v1/categories/${selectedCategory._id}`, {
        method: 'DELETE',
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        setFormError(
          data?.error?.message ||
          'Cannot delete category referenced by existing transactions or subcategories.'
        );
        return;
      }

      setIsDeleteModalOpen(false);
      setSelectedCategory(null);
      fetchCategories();
    } catch {
      setFormError('Network error while deleting category');
    } finally {
      setIsSubmitting(false);
    }
  };

  const defaultCategoryCount = flatCategories.filter((c) => c.isDefault).length;
  const customCategoryCount = flatCategories.filter((c) => !c.isDefault).length;

  return (
    <div className="p-6 sm:p-8 space-y-8 max-w-7xl mx-auto w-full">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white flex items-center gap-3">
            <span>Category Taxonomy</span>
              <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30">
                {flatCategories.length} Categories
              </span>
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Organize expenses and income into hierarchical buckets for financial planning, budgeting, and analytics.
          </p>
        </div>

        <button
          onClick={() => handleOpenCreate()}
          className="inline-flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold px-4 py-2.5 rounded-xl shadow-lg shadow-blue-600/20 text-sm transition-all cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Add Custom Category</span>
        </button>
      </div>

      {errorMessage && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-sm flex items-center gap-3">
          <AlertCircle className="w-5 h-5 text-rose-400 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Tabs & Metrics */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setActiveTab(CategoryType.EXPENSE)}
            className={`px-5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${activeTab === CategoryType.EXPENSE
              ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30 shadow-md'
              : 'bg-white dark:bg-[#111827] text-slate-400 hover:text-slate-200 border border-slate-200 dark:border-slate-800'
              }`}
          >
            Expense Categories
          </button>
          <button
            onClick={() => setActiveTab(CategoryType.INCOME)}
            className={`px-5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${activeTab === CategoryType.INCOME
                ? 'bg-blue-600 text-white border border-blue-600 shadow-sm'
                : 'bg-white dark:bg-[#111827] text-slate-400 hover:text-slate-200 border border-slate-200 dark:border-slate-800'
              }`}
          >
            Income Categories
          </button>
        </div>

        <div className="flex items-center gap-4 text-xs text-slate-400">
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-blue-600" />
            <span>{defaultCategoryCount} System Defaults</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-blue-500" />
            <span>{customCategoryCount} Custom</span>
          </span>
        </div>
      </div>

      {/* Category Tree Listing */}
      {isLoading ? (
        <div className="p-16 flex flex-col items-center justify-center text-slate-400 gap-3">
          <RefreshCw className="w-6 h-6 animate-spin text-blue-600 dark:text-blue-400" />
          <p className="text-sm font-medium">Loading category taxonomy...</p>
        </div>
      ) : categoriesTree.length === 0 ? (
        <div className="p-12 text-center rounded-2xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 space-y-4">
          <Tag className="w-10 h-10 text-slate-500 mx-auto" />
          <p className="text-sm font-semibold text-white">No categories found in this section</p>
          <button
            onClick={() => handleOpenCreate()}
            className="inline-flex items-center gap-2 text-xs font-semibold bg-blue-600 text-white px-4 py-2 rounded-xl"
          >
            <Plus className="w-4 h-4" />
            <span>Add Category</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {categoriesTree.map((parent) => {
            const hasChildren = parent.subcategories && parent.subcategories.length > 0;
            const isExpanded = Boolean(expandedNodes[parent._id]);

            return (
              <div
                key={parent._id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden shadow-lg transition-all"
              >
                {/* Parent Row */}
                <div className="p-4 sm:p-5 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => toggleExpand(parent._id)}
                      className={`p-1 rounded-lg text-slate-400 hover:text-white transition-colors ${!hasChildren && 'invisible'
                        }`}
                      aria-label="Toggle Subcategories"
                    >
                      {isExpanded ? (
                        <ChevronDown className="w-4 h-4" />
                      ) : (
                        <ChevronRight className="w-4 h-4" />
                      )}
                    </button>

                    <div
                      className="w-9 h-9 rounded-xl flex items-center justify-center shadow-md shrink-0"
                      style={{
                        backgroundColor: `${parent.color}20`,
                        color: parent.color,
                      }}
                    >
                      <Tag className="w-4 h-4" />
                    </div>

                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-bold text-white">{parent.name}</h3>
                        {parent.isDefault ? (
                          <span className="text-[10px] font-semibold text-slate-400 bg-slate-800/80 px-2 py-0.5 rounded-md border border-slate-700/60">
                            Default
                          </span>
                        ) : (
                          <span className="text-[10px] font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200 dark:text-blue-300 dark:bg-blue-500/15 dark:border-blue-500/30">
                            Custom
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-400">
                        {hasChildren ? `${parent.subcategories.length} Subcategories` : 'Top-level category'}
                      </p>
                    </div>
                    </div>

                    {/* Quick Action Buttons */}
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleOpenCreate(parent)}
                        title="Add Subcategory"
                        className="flex items-center gap-1.5 text-xs font-semibold bg-slate-800/80 hover:bg-slate-700 text-slate-300 px-3 py-1.5 rounded-xl transition-colors cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                        <span className="hidden sm:inline">Add Subcategory</span>
                      </button>

                      {!parent.isDefault && (
                        <>
                          <button
                            onClick={() => handleOpenEdit(parent)}
                            title="Edit Category"
                            className="p-1.5 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer text-slate-400"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => {
                              setSelectedCategory(parent);
                              setFormError(null);
                              setIsDeleteModalOpen(true);
                            }}
                            title="Delete Category"
                            className="p-1.5 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors cursor-pointer text-slate-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Subcategories Container */}
                  {hasChildren && isExpanded && (
                    <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 divide-y divide-slate-800/40">
                      {parent.subcategories.map((child) => (
                        <div
                          key={child._id}
                          className="pl-14 pr-5 py-3 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="flex items-center gap-2.5">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: child.color }}
                            />
                            <span className="font-semibold text-slate-200">{child.name}</span>
                            {child.isDefault ? (
                              <span className="text-[9px] text-slate-500 bg-slate-800 px-1.5 py-0.5 rounded">
                                System
                              </span>
                            ) : (
                                <span className="text-[9px] text-blue-700 bg-blue-50 dark:text-blue-300 dark:bg-blue-500/15 px-1.5 py-0.5 rounded">
                                  Custom
                                </span>
                          )}
                              </div>

                        {!child.isDefault && (
                              <div className="flex items-center gap-1">
                                <button
                                  onClick={() => handleOpenEdit(child)}
                                  className="p-1 text-slate-400 hover:text-white"
                                >
                                  <Edit className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => {
                                    setSelectedCategory(child);
                                    setFormError(null);
                                    setIsDeleteModalOpen(true);
                                  }}
                                  className="p-1 text-slate-400 hover:text-rose-400"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                    ))}
                        </div>
                      )}
                    </div>
                  );
          })}
                </div>
      )}

                {/* CREATE CATEGORY MODAL */}
                {isCreateModalOpen && (
                  <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/35 dark:bg-black/60 backdrop-blur-sm">
                    <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-lg p-6 shadow-2xl space-y-5">
                      <div className="flex items-center justify-between border-b border-slate-800 pb-4">
                        <h2 className="text-lg font-bold text-white flex items-center gap-2">
                          <Tag className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                          <span>Create New Category</span>
                        </h2>
                        <button
                          onClick={() => setIsCreateModalOpen(false)}
                          className="text-slate-400 hover:text-white"
                        >
                          <X className="w-5 h-5" />
                        </button>
                      </div>

                      {formError && (
                        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs flex items-center gap-2">
                          <AlertCircle className="w-4 h-4 shrink-0" />
                          <span>{formError}</span>
                        </div>
                      )}

                      <form onSubmit={handleCreateSubmit} className="space-y-4">
                        <div>
                          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                            Category Name *
                          </label>
                          <input
                            type="text"
                            required
                            placeholder="e.g. Electric Vehicle Charging"
                            value={formData.name}
                            onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                            className="w-full bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 focus:border-blue-600 rounded-xl px-3.5 py-2 text-sm text-slate-900 dark:text-white"
                          />
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                              Category Type *
                            </label>
                            <CustomSelect
                              value={formData.type}
                              onChange={(e) => setFormData({ ...formData, type: e.target.value as CategoryType })}
                              className="w-full bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 focus:border-blue-600 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white"
                            >
                              <option value={CategoryType.EXPENSE}>Expense</option>
                              <option value={CategoryType.INCOME}>Income</option>
                            </CustomSelect>
                          </div>

                          <div>
                            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                              Parent Category (Optional)
                            </label>
                            <CustomSelect
                              value={formData.parentId}
                              onChange={(e) => setFormData({ ...formData, parentId: e.target.value })}
                              className="w-full bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 focus:border-blue-600 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white"
                            >
                              <option value="">None (Top-Level Category)</option>
                              {categoriesTree
                                .filter((c) => c.type === formData.type)
                                .map((p) => (
                                  <option key={p._id} value={p._id}>
                                    {p.name}
                                  </option>
                                ))}
                            </CustomSelect>
                          </div>
                        </div>

                        {/* Color Presets */}
                        <div>
                          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                            Theme Color
                          </label>
                          <div className="flex flex-wrap items-center gap-2">
                            {COLOR_PRESETS.map((color) => (
                              <button
                                key={color}
                                type="button"
                                onClick={() => setFormData({ ...formData, color })}
                                className={`w-7 h-7 rounded-full border-2 transition-transform cursor-pointer ${formData.color === color ? 'scale-110 border-white' : 'border-transparent'
                                  }`}
                                style={{ backgroundColor: color }}
                              />
                            ))}
                          </div>
                        </div>

                        <div className="flex justify-end gap-3 pt-4 border-t border-slate-800">
                          <button
                            type="button"
                            onClick={() => setIsCreateModalOpen(false)}
                            className="px-4 py-2 text-xs font-semibold text-slate-400 hover:text-white"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={isSubmitting}
                            className="bg-blue-600 hover:bg-blue-700 text-white font-semibold px-5 py-2 rounded-xl text-xs transition-colors disabled:opacity-50"
                          >
                            {isSubmitting ? 'Creating...' : 'Create Category'}
                          </button>
                        </div>
                      </form>
                    </div>
                  </div>
                )}

                {/* EDIT CATEGORY MODAL */}
                {isEditModalOpen && selectedCategory && (
                  <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/35 dark:bg-black/60 backdrop-blur-sm">
                    <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-lg p-6 shadow-2xl space-y-5">
                      <div className="flex items-center justify-between border-b border-slate-800 pb-4">
                        <h2 className="text-lg font-bold text-white flex items-center gap-2">
                          <Edit className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                          <span>Edit Category</span>
                        </h2>
                        <button
                          onClick={() => setIsEditModalOpen(false)}
                          className="text-slate-400 hover:text-white"
                        >
                          <X className="w-5 h-5" />
                        </button>
                      </div>

                      {formError && (
                        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs flex items-center gap-2">
                          <AlertCircle className="w-4 h-4 shrink-0" />
                          <span>{formError}</span>
                        </div>
                      )}

                      <form onSubmit={handleEditSubmit} className="space-y-4">
                        <div>
                          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                            Category Name *
                          </label>
                          <input
                            type="text"
                            required
                            value={formData.name}
                            onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                            className="w-full bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 focus:border-blue-600 rounded-xl px-3.5 py-2 text-sm text-slate-900 dark:text-white"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                            Parent Category
                          </label>
                          <CustomSelect
                            value={formData.parentId}
                            onChange={(e) => setFormData({ ...formData, parentId: e.target.value })}
                            className="w-full bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 focus:border-blue-600 rounded-xl px-3 py-2 text-sm text-slate-900 dark:text-white"
                          >
                            <option value="">None (Top-Level Category)</option>
                            {categoriesTree
                              .filter((c) => c.type === selectedCategory.type && c._id !== selectedCategory._id)
                              .map((p) => (
                                <option key={p._id} value={p._id}>
                                  {p.name}
                                </option>
                              ))}
                          </CustomSelect>
                        </div>

                        {/* Color Presets */}
                        <div>
                          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                            Theme Color
                          </label>
                          <div className="flex flex-wrap items-center gap-2">
                            {COLOR_PRESETS.map((color) => (
                              <button
                                key={color}
                                type="button"
                                onClick={() => setFormData({ ...formData, color })}
                                className={`w-7 h-7 rounded-full border-2 transition-transform cursor-pointer ${formData.color === color ? 'scale-110 border-white' : 'border-transparent'
                                  }`}
                                style={{ backgroundColor: color }}
                              />
                            ))}
                          </div>
                        </div>

                        <div className="flex justify-end gap-3 pt-4 border-t border-slate-800">
                          <button
                            type="button"
                            onClick={() => setIsEditModalOpen(false)}
                            className="px-4 py-2 text-xs font-semibold text-slate-400 hover:text-white"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={isSubmitting}
                            className="bg-blue-600 hover:bg-blue-700 text-white font-semibold px-5 py-2 rounded-xl text-xs transition-colors disabled:opacity-50"
                          >
                            {isSubmitting ? 'Saving...' : 'Save Changes'}
                          </button>
                        </div>
                      </form>
                    </div>
                  </div>
                )}

                {/* DELETE CONFIRMATION MODAL */}
                {isDeleteModalOpen && selectedCategory && (
                  <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/35 dark:bg-black/60 backdrop-blur-sm">
                    <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-4">
                      <div className="flex items-center gap-3 text-rose-400">
                        <div className="p-2 rounded-xl bg-rose-500/10 border border-rose-500/20">
                          <Trash2 className="w-5 h-5" />
                        </div>
                        <h3 className="text-base font-bold text-white">Delete Category</h3>
                      </div>

                      <p className="text-xs text-slate-300 leading-relaxed">
                        Are you sure you want to permanently delete <strong className="text-white">{selectedCategory.name}</strong>?
                      </p>

                      {formError && (
                        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs flex items-center gap-2">
                          <AlertCircle className="w-4 h-4 shrink-0" />
                          <span>{formError}</span>
                        </div>
                      )}

                      <div className="flex justify-end gap-3 pt-3">
                        <button
                          type="button"
                          onClick={() => setIsDeleteModalOpen(false)}
                          className="px-4 py-2 text-xs font-semibold text-slate-400 hover:text-white"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={handleDeleteCategory}
                          className="bg-rose-500 hover:bg-rose-600 text-white font-semibold px-4 py-2 rounded-xl text-xs transition-colors disabled:opacity-50"
                        >
                          {isSubmitting ? 'Deleting...' : 'Confirm Delete'}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          }

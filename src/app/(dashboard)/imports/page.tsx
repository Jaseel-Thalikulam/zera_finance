'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import {
  UploadCloud,
  FileSpreadsheet,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  ArrowLeft,
  RefreshCw,
  History,
  Info,
  Calendar,
  CreditCard,
  Building,
  Check,
  X,
  Eye,
  Sliders,
  DollarSign,
  TrendingDown,
  TrendingUp,
  ArrowRightLeft,
  ShieldAlert,
  Ban,
  Scale,
} from 'lucide-react';
import { CustomSelect } from '@/components/ui/CustomSelect';

interface AccountOption {
  _id: string;
  name: string;
  accountType: string;
  currency: string;
  currentBalance?: string;
  institutionName?: string;
  accountNumberLast4?: string;
  isArchived: boolean;
}

interface CategoryOption {
  _id: string;
  name: string;
  type: string;
  color?: string;
  icon?: string;
}

interface StagedResult {
  importBatchId: string;
  filename: string;
  fileType: string;
  fileSize: number;
  totalRows: number;
  headers: string[];
  sampleRows: Record<string, string>[];
  suggestedMapping: {
    dateColumn: string;
    descriptionColumn: string;
    debitColumn?: string;
    creditColumn?: string;
    amountColumn?: string;
    typeColumn?: string;
    referenceColumn?: string;
    balanceColumn?: string;
    dateFormat: string;
    hasHeaderRow: boolean;
    headerRowIndex: number;
  };
  isDuplicateFileWarning?: boolean;
}

interface EvaluatedRow {
  rowNumber: number;
  rawRow: Record<string, string>;
  dateStr: string;
  description: string;
  amount: string;
  type: 'INCOME' | 'EXPENSE' | 'TRANSFER' | 'REFUND' | 'ADJUSTMENT';
  classification?: string;
  requiresReview?: boolean;
  reviewReason?: string;
  potentialTransfer?: {
    isPotentialTransfer: boolean;
    matchedAccountId?: string;
    matchedAccountName?: string;
    confidence: 'HIGH' | 'MEDIUM' | 'LOW';
    reason: string;
  };
  bankReference?: string;
  runningBalance?: string;
  isValid: boolean;
  validationError?: string;
  duplicateInfo: {
    status: 'EXACT_DUPLICATE' | 'POSSIBLE_DUPLICATE' | 'UNIQUE' | 'INVALID';
    reason?: string;
    matchedTransactionId?: string;
    matchedDate?: string;
    matchedDescription?: string;
    matchedAmount?: string;
    confidence: 'HIGH' | 'MEDIUM' | 'LOW' | 'NONE';
    defaultAction: 'SKIP' | 'IMPORT';
  };
  selectedAction: 'IMPORT' | 'SKIP';
  suggestedCategoryId?: string;
}

interface PreviewSummary {
  totalRows: number;
  validRows: number;
  invalidRows: number;
  exactDuplicates: number;
  possibleDuplicates: number;
  uniqueRows: number;
  potentialTransfersCount?: number;
  reviewRequiredCount?: number;
  totalDebitAmount: string;
  totalCreditAmount: string;
}

interface ReconciliationData {
  statementOpeningBalance?: string;
  statementClosingBalance?: string;
  totalDebitAmount: string;
  totalCreditAmount: string;
  netStatementChange: string;
  currentLedgerBalance: string;
  projectedLedgerBalance: string;
  expectedClosingBalance?: string;
  discrepancyAmount?: string;
  hasDiscrepancy: boolean;
  runningBalanceContinuityBroken: boolean;
  discrepantRowNumbers: number[];
  reconciliationNotes: string[];
}

interface ImportBatchHistoryItem {
  _id: string;
  filename: string;
  fileType: string;
  totalRows: number;
  successfulRows: number;
  skippedRows: number;
  status: string;
  createdAt: string;
  accountId?: {
    name: string;
    accountType: string;
    institutionName?: string;
  };
}

export default function StatementImportPage() {
  const [activeTab, setActiveTab] = useState<'wizard' | 'history'>('wizard');
  const [wizardStep, setWizardStep] = useState<number>(1);

  // Data states
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState<string>('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [stagedData, setStagedData] = useState<StagedResult | null>(null);

  // Mapping states
  const [mappingMode, setMappingMode] = useState<'SPLIT' | 'SINGLE'>('SPLIT');
  const [dateCol, setDateCol] = useState<string>('');
  const [descCol, setDescCol] = useState<string>('');
  const [debitCol, setDebitCol] = useState<string>('');
  const [creditCol, setCreditCol] = useState<string>('');
  const [amountCol, setAmountCol] = useState<string>('');
  const [typeCol, setTypeCol] = useState<string>('');
  const [refCol, setRefCol] = useState<string>('');
  const [balanceCol, setBalanceCol] = useState<string>('');
  const [dateFormat, setDateFormat] = useState<string>('AUTO');

  // Preview & Evaluation states
  const [isPreviewing, setIsPreviewing] = useState<boolean>(false);
  const [previewRows, setPreviewRows] = useState<EvaluatedRow[]>([]);
  const [previewSummary, setPreviewSummary] = useState<PreviewSummary | null>(null);
  const [reconciliation, setReconciliation] = useState<ReconciliationData | null>(null);
  const [rowCategoryMap, setRowCategoryMap] = useState<Record<number, string>>({});
  const [rowTransferMap, setRowTransferMap] = useState<
    Record<number, { isTransfer: boolean; linkedAccountId?: string }>
  >({});
  const [previewFilter, setPreviewFilter] = useState<'ALL' | 'UNIQUE' | 'DUPLICATES' | 'TRANSFERS' | 'REVIEW' | 'INVALID'>('ALL');

  // Commit states
  const [isCommitting, setIsCommitting] = useState<boolean>(false);
  const [commitResult, setCommitResult] = useState<{
    importedRows: number;
    skippedRows: number;
    currentAccountBalance: string;
  } | null>(null);

  // History state
  const [historyBatches, setHistoryBatches] = useState<ImportBatchHistoryItem[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState<boolean>(false);

  // Feedback states
  const [errorMessage, setErrorMessage] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Load initial accounts and categories
  useEffect(() => {
    async function loadInitial() {
      try {
        const [accRes, catRes] = await Promise.all([
          fetch('/api/v1/accounts'),
          fetch('/api/v1/categories'),
        ]);

        if (accRes.ok) {
          const accData = await accRes.json();
          if (accData.success && accData.data?.accounts) {
            const activeAccs = accData.data.accounts.filter(
              (a: AccountOption) => !a.isArchived
            );
            setAccounts(activeAccs);
            if (activeAccs.length > 0) {
              setSelectedAccountId(activeAccs[0]._id);
            }
          }
        }

        if (catRes.ok) {
          const catData = await catRes.json();
          if (catData.success && catData.data?.categories) {
            setCategories(catData.data.categories);
          }
        }
      } catch {
        setErrorMessage('Failed to load accounts or categories. Please refresh.');
      }
    }

    loadInitial();
  }, []);

  // Fetch past import history
  const loadHistory = async () => {
    setIsLoadingHistory(true);
    try {
      const res = await fetch('/api/v1/imports?page=1&limit=25');
      if (res.ok) {
        const data = await res.json();
        if (data.success && data.data?.batches) {
          setHistoryBatches(data.data.batches);
        }
      }
    } catch {
      setErrorMessage('Could not load import history');
    } finally {
      setIsLoadingHistory(false);
    }
  };

  // Handle file selection
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      setSelectedFile(e.target.files[0]);
      setErrorMessage('');
    }
  };

  // Step 2 -> Step 3: Upload and stage statement
  const handleUploadAndStage = async () => {
    if (!selectedAccountId) {
      setErrorMessage('Please select a target account first.');
      return;
    }
    if (!selectedFile) {
      setErrorMessage('Please select a CSV or Excel statement file.');
      return;
    }

    setIsUploading(true);
    setErrorMessage('');

    try {
      const formData = new FormData();
      formData.append('accountId', selectedAccountId);
      formData.append('file', selectedFile);

      const res = await fetch('/api/v1/imports/upload', {
        method: 'POST',
        body: formData,
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        throw new Error(data.error?.message || 'Failed to upload and stage statement.');
      }

      const staged: StagedResult = data.data;
      setStagedData(staged);

      // Initialize mapping state from suggestions
      setDateCol(staged.suggestedMapping.dateColumn || '');
      setDescCol(staged.suggestedMapping.descriptionColumn || '');
      setDebitCol(staged.suggestedMapping.debitColumn || '');
      setCreditCol(staged.suggestedMapping.creditColumn || '');
      setAmountCol(staged.suggestedMapping.amountColumn || '');
      setTypeCol(staged.suggestedMapping.typeColumn || '');
      setRefCol(staged.suggestedMapping.referenceColumn || '');
      setBalanceCol(staged.suggestedMapping.balanceColumn || '');
      setDateFormat(staged.suggestedMapping.dateFormat || 'AUTO');

      if (staged.suggestedMapping.amountColumn && !staged.suggestedMapping.debitColumn) {
        setMappingMode('SINGLE');
      } else {
        setMappingMode('SPLIT');
      }

      setWizardStep(3);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setIsUploading(false);
    }
  };

  // Step 3 -> Step 4: Generate normalized preview
  const handleGeneratePreview = async () => {
    if (!stagedData) return;

    if (!dateCol) {
      setErrorMessage('Please map the Date column');
      return;
    }
    if (!descCol) {
      setErrorMessage('Please map the Description / Narration column');
      return;
    }
    if (mappingMode === 'SPLIT' && !debitCol && !creditCol) {
      setErrorMessage('Please map either the Debit or Credit column');
      return;
    }
    if (mappingMode === 'SINGLE' && !amountCol) {
      setErrorMessage('Please map the Amount column');
      return;
    }

    setIsPreviewing(true);
    setErrorMessage('');

    try {
      const payload = {
        importBatchId: stagedData.importBatchId,
        accountId: selectedAccountId,
        mapping: {
          dateColumn: dateCol,
          descriptionColumn: descCol,
          debitColumn: mappingMode === 'SPLIT' ? debitCol : undefined,
          creditColumn: mappingMode === 'SPLIT' ? creditCol : undefined,
          amountColumn: mappingMode === 'SINGLE' ? amountCol : undefined,
          typeColumn: typeCol || undefined,
          referenceColumn: refCol || undefined,
          balanceColumn: balanceCol || undefined,
          dateFormat,
          hasHeaderRow: true,
          headerRowIndex: 0,
        },
      };

      const res = await fetch('/api/v1/imports/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error?.message || 'Failed to generate preview');
      }

      const rows: EvaluatedRow[] = data.data.rows;
      setPreviewRows(rows);
      setPreviewSummary(data.data.summary);
      setReconciliation(data.data.reconciliation || null);

      // Prepopulate category map & potential transfer suggestions
      const initialCatMap: Record<number, string> = {};
      const initialTransferMap: Record<number, { isTransfer: boolean; linkedAccountId?: string }> = {};

      rows.forEach((r) => {
        if (r.suggestedCategoryId) {
          initialCatMap[r.rowNumber] = r.suggestedCategoryId;
        }
        if (r.potentialTransfer?.isPotentialTransfer && r.potentialTransfer.matchedAccountId) {
          initialTransferMap[r.rowNumber] = {
            isTransfer: true,
            linkedAccountId: r.potentialTransfer.matchedAccountId,
          };
        }
      });

      setRowCategoryMap(initialCatMap);
      setRowTransferMap(initialTransferMap);

      setWizardStep(4);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Preview generation failed');
    } finally {
      setIsPreviewing(false);
    }
  };

  // Toggle row action between IMPORT and SKIP
  const handleToggleRowAction = (rowNumber: number) => {
    setPreviewRows((prev) =>
      prev.map((r) => {
        if (r.rowNumber === rowNumber) {
          return {
            ...r,
            selectedAction: r.selectedAction === 'IMPORT' ? 'SKIP' : 'IMPORT',
          };
        }
        return r;
      })
    );
  };

  // Bulk actions
  const handleSelectAllUnique = () => {
    setPreviewRows((prev) =>
      prev.map((r) => {
        if (r.isValid && r.duplicateInfo.status === 'UNIQUE') {
          return { ...r, selectedAction: 'IMPORT' };
        }
        if (r.duplicateInfo.status === 'EXACT_DUPLICATE') {
          return { ...r, selectedAction: 'SKIP' };
        }
        return r;
      })
    );
  };

  const handleSkipAllDuplicates = () => {
    setPreviewRows((prev) =>
      prev.map((r) => {
        if (
          r.duplicateInfo.status === 'EXACT_DUPLICATE' ||
          r.duplicateInfo.status === 'POSSIBLE_DUPLICATE'
        ) {
          return { ...r, selectedAction: 'SKIP' };
        }
        return r;
      })
    );
  };

  const handleSelectAll = () => {
    setPreviewRows((prev) =>
      prev.map((r) => (r.isValid ? { ...r, selectedAction: 'IMPORT' } : r))
    );
  };

  const handleDeselectAll = () => {
    setPreviewRows((prev) => prev.map((r) => ({ ...r, selectedAction: 'SKIP' })));
  };

  // Cancel staged import safely
  const handleCancelImport = async () => {
    if (stagedData) {
      try {
        await fetch(`/api/v1/imports/${stagedData.importBatchId}/cancel`, { method: 'POST' });
      } catch {
        // Ignore
      }
    }
    handleResetWizard();
  };

  // Step 4 -> Step 5: Confirm import into ledger
  const handleConfirmImport = async () => {
    if (!stagedData) return;

    const approvedRows = previewRows
      .filter((r) => r.isValid && r.selectedAction === 'IMPORT')
      .map((r) => {
        const transferConfig = rowTransferMap[r.rowNumber];
        return {
          rowNumber: r.rowNumber,
          date: r.dateStr,
          description: r.description,
          amount: r.amount,
          type: r.type,
          classification: (r.classification as import('@/types/enums').StatementClassification) || undefined,
          categoryId: rowCategoryMap[r.rowNumber] || null,
          bankReference: r.bankReference,
          isTransfer: Boolean(transferConfig?.isTransfer && transferConfig?.linkedAccountId),
          linkedAccountId: transferConfig?.linkedAccountId || undefined,
          action: 'IMPORT' as const,
          rawRow: r.rawRow,
        };
      });

    if (approvedRows.length === 0) {
      setErrorMessage('No valid transactions are selected for import. Please select at least one row.');
      return;
    }

    setIsCommitting(true);
    setErrorMessage('');

    try {
      const payload = {
        importBatchId: stagedData.importBatchId,
        accountId: selectedAccountId,
        rows: approvedRows,
      };

      const res = await fetch('/api/v1/imports/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error?.message || 'Failed to commit import into ledger');
      }

      setCommitResult({
        importedRows: data.data.importedRows,
        skippedRows: data.data.skippedRows,
        currentAccountBalance: data.data.currentAccountBalance,
      });
      setWizardStep(5);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Import failed during ledger commit');
    } finally {
      setIsCommitting(false);
    }
  };

  // Reset wizard
  const handleResetWizard = () => {
    setWizardStep(1);
    setSelectedFile(null);
    setStagedData(null);
    setPreviewRows([]);
    setPreviewSummary(null);
    setReconciliation(null);
    setCommitResult(null);
    setErrorMessage('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const selectedAccount = accounts.find((a) => a._id === selectedAccountId);
  const otherAccounts = accounts.filter((a) => a._id !== selectedAccountId);

  // Filtered preview rows
  const displayedPreviewRows = previewRows.filter((r) => {
    if (previewFilter === 'UNIQUE') return r.duplicateInfo.status === 'UNIQUE';
    if (previewFilter === 'DUPLICATES')
      return (
        r.duplicateInfo.status === 'EXACT_DUPLICATE' ||
        r.duplicateInfo.status === 'POSSIBLE_DUPLICATE'
      );
    if (previewFilter === 'TRANSFERS') return Boolean(r.potentialTransfer?.isPotentialTransfer);
    if (previewFilter === 'REVIEW') return Boolean(r.requiresReview);
    if (previewFilter === 'INVALID') return !r.isValid;
    return true;
  });

  const selectedImportCount = previewRows.filter(
    (r) => r.isValid && r.selectedAction === 'IMPORT'
  ).length;

  return (
    <div className="px-3.5 py-4 sm:p-6 lg:p-8 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:pb-8 space-y-6 sm:space-y-8 max-w-7xl mx-auto w-full min-w-0">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-slate-800 pb-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white flex items-center gap-3">
            <UploadCloud className="w-8 h-8 text-blue-600 dark:text-blue-400" />
            Bank Statement Import
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Import CSV or Excel bank statements, map columns, detect duplicates, and safely sync with your ledger.
          </p>
        </div>

        {/* Tab Switcher */}
        <div className="flex bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-1 shrink-0">
          <button
            onClick={() => setActiveTab('wizard')}
            className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors flex items-center gap-2 ${activeTab === 'wizard'
              ? 'bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-500/15 dark:text-blue-400 dark:border-blue-500/30'
              : 'text-slate-400 hover:text-white'
              }`}
          >
            <UploadCloud className="w-4 h-4" />
            Import Wizard
          </button>
          <button
            onClick={() => {
              setActiveTab('history');
              loadHistory();
            }}
            className={`px-4 py-2 text-sm font-medium rounded-lg transition-colors flex items-center gap-2 ${activeTab === 'history'
              ? 'bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-500/15 dark:text-blue-400 dark:border-blue-500/30'
              : 'text-slate-400 hover:text-white'
              }`}
          >
            <History className="w-4 h-4" />
            Import History
          </button>
        </div>
      </div>

      {/* Global Error Banner */}
      {errorMessage && (
        <div className="bg-rose-500/10 border border-rose-500/30 rounded-xl p-4 flex items-start gap-3 text-rose-300 text-sm animate-in fade-in">
          <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="font-semibold text-rose-200">Error</p>
            <p>{errorMessage}</p>
          </div>
          <button
            onClick={() => setErrorMessage('')}
            className="text-rose-400 hover:text-rose-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* VIEW: IMPORT HISTORY */}
      {activeTab === 'history' && (
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <h2 className="text-lg font-semibold text-slate-200">Past Statement Imports</h2>
            <button
              onClick={loadHistory}
              disabled={isLoadingHistory}
              className="px-3 py-1.5 text-xs font-medium rounded-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-800 flex items-center gap-1.5 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingHistory ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>

          {isLoadingHistory ? (
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center text-slate-400">
              <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-3 text-blue-600 dark:text-blue-400" />
              Loading import history...
            </div>
          ) : historyBatches.length === 0 ? (
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center text-slate-400">
              <FileSpreadsheet className="w-10 h-10 mx-auto mb-3 text-slate-600" />
              <p className="font-medium text-slate-300">No statement imports recorded yet</p>
              <p className="text-xs text-slate-500 mt-1">
                Upload your first bank statement using the wizard to see import activity here.
              </p>
              <button
                onClick={() => setActiveTab('wizard')}
                className="mt-4 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl text-sm transition-colors"
              >
                Start New Import
              </button>
            </div>
          ) : (
            <div className="bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm text-slate-300">
                  <thead className="bg-white dark:bg-[#111827] text-xs font-semibold text-slate-400 uppercase tracking-wider border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-3.5 px-4">Filename</th>
                      <th className="py-3.5 px-4">Account</th>
                      <th className="py-3.5 px-4">Status</th>
                      <th className="py-3.5 px-4 text-right">Imported</th>
                      <th className="py-3.5 px-4 text-right">Skipped</th>
                      <th className="py-3.5 px-4 text-right">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 font-mono text-xs">
                    {historyBatches.map((batch) => (
                      <tr key={batch._id} className="hover:bg-slate-800/30 transition-colors">
                        <td className="py-3.5 px-4 font-sans font-medium text-white flex items-center gap-2">
                          <FileSpreadsheet className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                          <span className="truncate max-w-[220px]">{batch.filename}</span>
                        </td>
                        <td className="py-3.5 px-4 font-sans text-slate-300">
                          {batch.accountId?.name || 'Unknown Account'}
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className={`px-2.5 py-1 rounded-full text-[10px] font-sans font-semibold uppercase ${batch.status === 'COMPLETED'
                              ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                              : batch.status === 'FAILED'
                                ? 'bg-rose-500/10 text-rose-400 border border-rose-500/30'
                                : batch.status === 'CANCELLED'
                                  ? 'bg-slate-800 text-slate-400'
                                  : 'bg-amber-500/10 text-amber-400 border border-amber-500/30'
                              }`}
                          >
                            {batch.status}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right text-emerald-400 font-bold">
                          {batch.successfulRows}
                        </td>
                        <td className="py-3.5 px-4 text-right text-slate-400">
                          {batch.skippedRows || 0}
                        </td>
                        <td className="py-3.5 px-4 text-right text-slate-400 font-sans">
                          {new Date(batch.createdAt).toLocaleDateString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* VIEW: WIZARD */}
      {activeTab === 'wizard' && (
        <div className="space-y-8">
          {/* Progress Indicator */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
            {[
              { step: 1, title: 'Select Account' },
              { step: 2, title: 'Upload Statement' },
              { step: 3, title: 'Map Columns' },
              { step: 4, title: 'Preview & Dedupe' },
              { step: 5, title: 'Completed' },
            ].map((s) => (
              <div
                key={s.step}
                className={`p-3 rounded-xl border flex items-center gap-3 transition-colors ${wizardStep === s.step
                  ? 'bg-blue-50 border-blue-500/40 text-blue-700 dark:bg-blue-500/10 dark:text-blue-400 shadow-sm shadow-blue-600/10'
                  : wizardStep > s.step
                    ? 'bg-white dark:bg-[#111827] border-blue-500/20 text-slate-700 dark:text-slate-300'
                    : 'bg-slate-50 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800 text-slate-500'
                  }`}
              >
                <div
                  className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${wizardStep === s.step
                    ? 'bg-blue-600 text-white'
                    : wizardStep > s.step
                      ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
                      : 'bg-slate-800 text-slate-500'
                    }`}
                >
                  {wizardStep > s.step ? <Check className="w-3.5 h-3.5" /> : s.step}
                </div>
                <span className="text-xs font-semibold truncate">{s.title}</span>
              </div>
            ))}
          </div>

          {/* STEP 1: SELECT ACCOUNT */}
          {wizardStep === 1 && (
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 space-y-6">
              <div>
                <h2 className="text-xl font-bold text-white">Step 1: Choose Financial Account</h2>
                <p className="text-sm text-slate-400 mt-1">
                  Select the bank account or credit card into which these statement transactions will be posted.
                </p>
              </div>

              {accounts.length === 0 ? (
                <div className="p-8 text-center bg-slate-50 dark:bg-slate-950/70 rounded-xl border border-slate-200 dark:border-slate-800">
                  <CreditCard className="w-8 h-8 text-slate-500 mx-auto mb-2" />
                  <p className="text-slate-300 font-medium">No accounts found</p>
                  <p className="text-xs text-slate-500 mt-1">
                    Please create a bank account or credit card first before importing statements.
                  </p>
                  <Link
                    href="/accounts"
                    className="inline-block mt-4 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl text-sm"
                  >
                    Go to Accounts
                  </Link>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {accounts.map((acc) => {
                    const isSelected = selectedAccountId === acc._id;
                    const isCreditCard = acc.accountType === 'CREDIT_CARD';

                    return (
                      <div
                        key={acc._id}
                        onClick={() => setSelectedAccountId(acc._id)}
                        className={`p-4 rounded-xl border cursor-pointer transition-all ${isSelected
                          ? 'bg-blue-50 dark:bg-blue-500/10 border-blue-600 shadow-md shadow-blue-600/10 scale-[1.01]'
                          : 'bg-slate-50 dark:bg-slate-950/70 border-slate-200 dark:border-slate-800 hover:border-slate-700'
                          }`}
                      >
                        <div className="flex items-start justify-between">
                          <div className="flex items-center gap-2.5">
                            <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-500/15 flex items-center justify-center text-blue-600 dark:text-blue-400">
                              {isCreditCard ? (
                                <CreditCard className="w-5 h-5" />
                              ) : (
                                <Building className="w-5 h-5" />
                              )}
                            </div>
                            <div>
                              <p className="text-sm font-semibold text-slate-900 dark:text-white truncate max-w-[150px]">
                                {acc.name}
                              </p>
                              <p className="text-[11px] text-slate-400">
                                {acc.institutionName || acc.accountType.replace('_', ' ')}
                              </p>
                            </div>
                          </div>
                            {isSelected && (
                              <div className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center">
                                <Check className="w-3.5 h-3.5 font-bold" />
                              </div>
                            )}
                          </div>

                          <div className="mt-4 pt-3 border-t border-slate-800/80 flex items-center justify-between text-xs">
                            <span className="text-slate-400">Current Balance:</span>
                            <span className="font-mono font-semibold text-white">
                              ₹{acc.currentBalance || '0.00'}
                            </span>
                          </div>
                        </div>
                        );
                    })}
                      </div>
                    )
                  }

                {/* Credit Card Notice */ }
                { selectedAccount?.accountType === 'CREDIT_CARD' && (
                      <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-3 text-amber-300 text-xs">
                        <Info className="w-4 h-4 shrink-0 mt-0.5" />
                        <div>
                          <p className="font-semibold text-amber-200">Credit Card Statement Classification Rules</p>
                          <p className="mt-0.5">
                            Debits will be recorded as card expenses. Credits will be classified into bill payments, merchant refunds, reversals, or cashback based on narration. Uncertain entries will be flagged for your review.
                          </p>
                        </div>
                      </div>
                    )}

                  <div className="flex justify-end pt-4 border-t border-slate-800">
                    <button
                      disabled={!selectedAccountId}
                      onClick={() => setWizardStep(2)}
                      className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold rounded-xl text-sm flex items-center gap-2 transition-all shadow-lg shadow-blue-600/20"
                    >
                      Continue to Upload
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 2: UPLOAD STATEMENT */}
              {wizardStep === 2 && (
                <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 space-y-6">
                  <div className="flex justify-between items-start">
                    <div>
                      <h2 className="text-xl font-bold text-white">Step 2: Upload Bank Statement</h2>
                      <p className="text-sm text-slate-400 mt-1">
                        Upload your statement in CSV or Excel (.xlsx) format for{' '}
                        <span className="text-emerald-400 font-semibold">{selectedAccount?.name}</span>.
                        <span className="text-blue-600 dark:text-blue-400 font-semibold">{selectedAccount?.name}</span>.
                      </p>
                    </div>
                    <button
                      onClick={() => setWizardStep(1)}
                      className="text-xs text-slate-400 hover:text-white flex items-center gap-1"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" /> Change Account
                    </button>
                  </div>

                  {/* Drag & Drop File Zone */}
                  <div
                    onClick={() => fileInputRef.current?.click()}
                    className="border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500/60 bg-slate-50 dark:bg-slate-950/70 rounded-2xl p-8 sm:p-12 text-center cursor-pointer transition-all group"
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".csv, .xlsx, text/csv, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                      className="hidden"
                      onChange={handleFileChange}
                    />
                    <div className="w-14 h-14 rounded-2xl bg-slate-800 group-hover:bg-blue-500/10 flex items-center justify-center text-slate-400 group-hover:text-blue-600 dark:hover:text-blue-400 mx-auto transition-colors shadow-inner">
                      <UploadCloud className="w-7 h-7" />
                    </div>
                    <p className="mt-4 text-sm font-semibold text-white">
                      {selectedFile ? selectedFile.name : 'Click to browse or drag and drop statement file'}
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                      Supports CSV and XLSX formats (Max 10MB). Legacy .xls files must be exported to .xlsx or .csv.
                    </p>
                    {selectedFile && (
                      <div className="mt-3 inline-flex items-center gap-2 px-3 py-1 bg-blue-50 border border-blue-200 dark:bg-blue-500/15 dark:border-blue-500/30 rounded-lg text-blue-700 dark:text-blue-300 text-xs font-mono">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {(selectedFile.size / 1024).toFixed(1)} KB ready to parse
                      </div>
                    )}
                  </div>

                {/* Security info card */}
                    <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-start gap-3 text-xs text-slate-400">
                      <CheckCircle2 className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-semibold text-slate-200">Security & Retention:</span> Statements are
                        parsed in memory with formula-injection neutralization. Raw staged rows are purged upon
                        import completion or cancellation.
                      </div>
                    </div>

                    <div className="flex justify-between items-center pt-4 border-t border-slate-800">
                      <button
                        onClick={() => setWizardStep(1)}
                        className="px-4 py-2 border border-slate-800 hover:bg-slate-800 text-slate-300 font-medium rounded-xl text-sm"
                      >
                        Back
                      </button>
                      <button
                        disabled={!selectedFile || isUploading}
                        onClick={handleUploadAndStage}
                        className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold rounded-xl text-sm flex items-center gap-2 transition-all shadow-lg shadow-blue-600/20"
                      >
                        {isUploading ? (
                          <>
                            <RefreshCw className="w-4 h-4 animate-spin" />
                            Parsing Statement...
                          </>
                        ) : (
                          <>
                            Continue to Mapping
                            <ArrowRight className="w-4 h-4" />
                          </>
                        )}
                      </button>
                    </div>
                  </div>
            )}

                  {/* STEP 3: COLUMN MAPPING */}
                  {wizardStep === 3 && stagedData && (
                    <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 space-y-6">
                      <div className="flex justify-between items-start">
                        <div>
                          <h2 className="text-xl font-bold text-white flex items-center gap-2.5">
                            <Sliders className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                            Step 3: Column Mapping Configuration
                          </h2>
                          <p className="text-sm text-slate-400 mt-1">
                            Verify and map the statement columns to WealthOS ledger fields. Auto-mapping heuristics
                            have pre-selected likely columns.
                          </p>
                        </div>
                        <div className="flex items-center gap-3">
                          <button
                            onClick={handleCancelImport}
                            className="px-3 py-1.5 text-xs text-rose-400 hover:bg-rose-500/10 border border-rose-500/20 rounded-lg flex items-center gap-1 transition-colors"
                          >
                            <Ban className="w-3.5 h-3.5" /> Cancel Import
                          </button>
                          <div className="text-right">
                            <span className="text-xs text-slate-400">Rows Detected:</span>
                            <p className="text-lg font-bold font-mono text-emerald-400">{stagedData.totalRows}</p>
                            <p className="text-lg font-bold font-mono text-blue-600 dark:text-blue-400">{stagedData.totalRows}</p>
                          </div>
                        </div>
                      </div>

                      {/* Duplicate Statement Warning */}
                      {stagedData.isDuplicateFileWarning && (
                        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-3 text-amber-300 text-xs">
                          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                          <div>
                            <span className="font-semibold text-amber-200">Duplicate Statement Alert:</span> A file
                            with the exact same cryptographic hash was previously imported for this account. Proceeding
                            will check for duplicate ledger transactions.
                          </div>
                        </div>
                      )}

                      {/* Raw File Preview Samples Table */}
                      <div className="space-y-2">
                        <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                          Raw Statement Sample (First {stagedData.sampleRows.length} Rows)
                        </p>
                        <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto max-h-48">
                          <table className="w-full text-left text-xs font-mono text-slate-300">
                            <thead className="bg-white dark:bg-[#111827] text-slate-400 border-b border-slate-200 dark:border-slate-800 sticky top-0">
                              <tr>
                                {stagedData.headers.map((h, i) => (
                                  <th key={i} className="py-2.5 px-3 whitespace-nowrap font-semibold">
                                    {h}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/60">
                              {stagedData.sampleRows.map((row, rIdx) => (
                                <tr key={rIdx} className="hover:bg-slate-800/30">
                                  {stagedData.headers.map((h, cIdx) => (
                                    <td key={cIdx} className="py-2 px-3 whitespace-nowrap truncate max-w-[200px]">
                                      {row[h] || '—'}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>

                      {/* Mapping Controls Form */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-slate-800">
                        {/* Date Column */}
                        <div className="space-y-1.5">
                          <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                            <Calendar className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                            Transaction Date Column <span className="text-rose-400">*</span>
                          </label>
                          <CustomSelect
                            value={dateCol}
                            onChange={(e) => setDateCol(e.target.value)}
                            className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                          >
                            <option value="">-- Select Date Column --</option>
                            {stagedData.headers.map((h) => (
                              <option key={h} value={h}>
                                {h}
                              </option>
                            ))}
                          </CustomSelect>
                        </div>

                        {/* Description Column */}
                        <div className="space-y-1.5">
                          <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                            <FileSpreadsheet className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                            Description / Narration Column <span className="text-rose-400">*</span>
                          </label>
                          <CustomSelect
                            value={descCol}
                            onChange={(e) => setDescCol(e.target.value)}
                            className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                          >
                            <option value="">-- Select Description Column --</option>
                            {stagedData.headers.map((h) => (
                              <option key={h} value={h}>
                                {h}
                              </option>
                            ))}
                          </CustomSelect>
                        </div>

                        {/* Amount Mode Toggle */}
                        <div className="md:col-span-2 space-y-3 pt-2">
                          <div className="flex items-center justify-between">
                            <label className="text-xs font-semibold text-slate-300">
                              Amount Format in Statement
                            </label>
                            <div className="flex bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-0.5">
                              <button
                                type="button"
                                onClick={() => setMappingMode('SPLIT')}
                                className={`px-3 py-1 text-xs rounded-md font-medium transition-colors ${mappingMode === 'SPLIT'
                                  ? 'bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-500/15 dark:text-blue-400 dark:border-blue-500/30'
                                  : 'text-slate-400 hover:text-white'
                                  }`}
                              >
                                Separate Debit & Credit
                              </button>
                              <button
                                type="button"
                                onClick={() => setMappingMode('SINGLE')}
                                className={`px-3 py-1 text-xs rounded-md font-medium transition-colors ${mappingMode === 'SINGLE'
                                  ? 'bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-500/15 dark:text-blue-400 dark:border-blue-500/30'
                                  : 'text-slate-400 hover:text-white'
                                  }`}
                              >
                                Single Signed Amount
                              </button>
                            </div>
                          </div>

                          {mappingMode === 'SPLIT' ? (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                              <div className="space-y-1.5">
                                <label className="text-xs font-semibold text-rose-300 flex items-center gap-1.5">
                                  <TrendingDown className="w-3.5 h-3.5" />
                                  Debit / Withdrawal Column
                                </label>
                                <CustomSelect
                                  value={debitCol}
                                  onChange={(e) => setDebitCol(e.target.value)}
                                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                                >
                                  <option value="">-- Select Debit Column (Optional if Credit mapped) --</option>
                                  {stagedData.headers.map((h) => (
                                    <option key={h} value={h}>
                                      {h}
                                    </option>
                                  ))}
                                </CustomSelect>
                              </div>

                              <div className="space-y-1.5">
                                <label className="text-xs font-semibold text-blue-700 dark:text-blue-300 flex items-center gap-1.5">
                                  <TrendingUp className="w-3.5 h-3.5" />
                                  Credit / Deposit Column
                                </label>
                                  <CustomSelect
                                    value={creditCol}
                                    onChange={(e) => setCreditCol(e.target.value)}
                                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                                  >
                                    <option value="">-- Select Credit Column (Optional if Debit mapped) --</option>
                                    {stagedData.headers.map((h) => (
                                      <option key={h} value={h}>
                                        {h}
                                      </option>
                                    ))}
                                  </CustomSelect>
                              </div>
                            </div>
                          ) : (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                              <div className="space-y-1.5">
                                <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                                  <DollarSign className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                                  Transaction Amount Column <span className="text-rose-400">*</span>
                                </label>
                                <CustomSelect
                                  value={amountCol}
                                  onChange={(e) => setAmountCol(e.target.value)}
                                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                                >
                                  <option value="">-- Select Amount Column --</option>
                                  {stagedData.headers.map((h) => (
                                    <option key={h} value={h}>
                                      {h}
                                    </option>
                                  ))}
                                </CustomSelect>
                              </div>

                              <div className="space-y-1.5">
                                <label className="text-xs font-semibold text-slate-300">
                                  CR / DR Indicator Column (Optional)
                                </label>
                                <CustomSelect
                                  value={typeCol}
                                  onChange={(e) => setTypeCol(e.target.value)}
                                  className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                                >
                                  <option value="">-- None (Inferred from sign +/-) --</option>
                                  {stagedData.headers.map((h) => (
                                    <option key={h} value={h}>
                                      {h}
                                    </option>
                                  ))}
                                </CustomSelect>
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Reference Number Column */}
                        <div className="space-y-1.5">
                          <label className="text-xs font-semibold text-slate-300">
                            Cheque / Reference / UTR Number Column (Optional)
                          </label>
                          <CustomSelect
                            value={refCol}
                            onChange={(e) => setRefCol(e.target.value)}
                            className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                          >
                            <option value="">-- None (No reference column) --</option>
                            {stagedData.headers.map((h) => (
                              <option key={h} value={h}>
                                {h}
                              </option>
                            ))}
                          </CustomSelect>
                          <p className="text-[11px] text-slate-500">
                            Strongest signal for exact duplicate detection against existing transactions.
                          </p>
                        </div>

                        {/* Balance Column (for Reconciliation) */}
                        <div className="space-y-1.5">
                          <label className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                            <Scale className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                            Running Balance Column (Optional, for Reconciliation)
                          </label>
                          <CustomSelect
                            value={balanceCol}
                            onChange={(e) => setBalanceCol(e.target.value)}
                            className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                          >
                            <option value="">-- None --</option>
                            {stagedData.headers.map((h) => (
                              <option key={h} value={h}>
                                {h}
                              </option>
                            ))}
                          </CustomSelect>
                        </div>

                        {/* Date Format Hint */}
                        <div className="space-y-1.5 md:col-span-2">
                          <label className="text-xs font-semibold text-slate-300">Date Format</label>
                          <CustomSelect
                            value={dateFormat}
                            onChange={(e) => setDateFormat(e.target.value)}
                            className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                          >
                            <option value="AUTO">Auto Detect (Indian DD/MM/YYYY, DD-MMM-YYYY, ISO)</option>
                            <option value="DD/MM/YYYY">DD/MM/YYYY (e.g. 15/08/2026)</option>
                            <option value="DD-MM-YYYY">DD-MM-YYYY (e.g. 15-08-2026)</option>
                            <option value="DD-MMM-YYYY">DD-MMM-YYYY (e.g. 15-Aug-2026)</option>
                            <option value="YYYY-MM-DD">YYYY-MM-DD (ISO 2026-08-15)</option>
                          </CustomSelect>
                        </div>
                      </div>

                      <div className="flex justify-between items-center pt-4 border-t border-slate-800">
                        <button
                          onClick={() => setWizardStep(2)}
                          className="px-4 py-2 border border-slate-800 hover:bg-slate-800 text-slate-300 font-medium rounded-xl text-sm"
                        >
                          Back to Upload
                        </button>
                        <button
                          disabled={isPreviewing}
                          onClick={handleGeneratePreview}
                          className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold rounded-xl text-sm flex items-center gap-2 transition-all shadow-lg shadow-blue-600/20"
                        >
                          {isPreviewing ? (
                            <>
                              <RefreshCw className="w-4 h-4 animate-spin" />
                              Analyzing Duplicates & Reconciliation...
                            </>
                          ) : (
                            <>
                              Preview & Detect Duplicates
                              <ArrowRight className="w-4 h-4" />
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* STEP 4: PREVIEW & DEDUPLICATION */}
                  {wizardStep === 4 && previewSummary && (
                    <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 space-y-6">
                      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                        <div>
                          <h2 className="text-xl font-bold text-white flex items-center gap-2">
                            <Eye className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                            Step 4: Interactive Review & Duplicate Resolution
                          </h2>
                          <p className="text-sm text-slate-400 mt-1">
                            Review normalized transactions before committing to your financial ledger. Exact duplicates
                            are skipped by default, while potential repeated purchases are preserved for review.
                          </p>
                        </div>

                        <div className="flex items-center gap-3">
                          <button
                            onClick={handleCancelImport}
                            className="px-3 py-1.5 text-xs text-rose-400 hover:bg-rose-500/10 border border-rose-500/20 rounded-lg flex items-center gap-1 transition-colors"
                          >
                            <Ban className="w-3.5 h-3.5" /> Cancel
                          </button>
                          <button
                            onClick={() => setWizardStep(3)}
                            className="text-xs text-slate-400 hover:text-white flex items-center gap-1"
                          >
                            <ArrowLeft className="w-3.5 h-3.5" /> Adjust Mapping
                          </button>
                        </div>
                      </div>

                      {/* Summary Metrics Cards */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
                        <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl">
                          <span className="text-[10px] uppercase font-semibold text-slate-400">Total Rows</span>
                          <p className="text-lg font-bold font-mono text-white mt-0.5">{previewSummary.totalRows}</p>
                        </div>
                        <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-blue-200 dark:border-blue-500/20 rounded-xl">
                          <span className="text-[10px] uppercase font-semibold text-blue-600 dark:text-blue-400">Unique</span>
                          <p className="text-lg font-bold font-mono text-blue-600 dark:text-blue-400 mt-0.5">
                            {previewSummary.uniqueRows}
                          </p>
                        </div>
                            <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-amber-500/20 rounded-xl">
                              <span className="text-[10px] uppercase font-semibold text-amber-400">Exact Dupes</span>
                              <p className="text-lg font-bold font-mono text-amber-400 mt-0.5">
                                {previewSummary.exactDuplicates}
                              </p>
                            </div>
                            <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-blue-500/20 rounded-xl">
                              <span className="text-[10px] uppercase font-semibold text-blue-400">Possible Dupes</span>
                              <p className="text-lg font-bold font-mono text-blue-400 mt-0.5">
                                {previewSummary.possibleDuplicates}
                              </p>
                            </div>
                            <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-blue-500/20 rounded-xl">
                              <span className="text-[10px] uppercase font-semibold text-blue-400">Transfers</span>
                              <p className="text-lg font-bold font-mono text-blue-400 mt-0.5">
                                {previewSummary.potentialTransfersCount || 0}
                              </p>
                            </div>
                            <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-rose-500/20 rounded-xl">
                              <span className="text-[10px] uppercase font-semibold text-rose-400">Total Debit</span>
                              <p className="text-base font-bold font-mono text-rose-400 mt-0.5">
                                ₹{previewSummary.totalDebitAmount}
                              </p>
                            </div>
                            <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-teal-500/20 rounded-xl">
                              <span className="text-[10px] uppercase font-semibold text-teal-400">Total Credit</span>
                              <p className="text-base font-bold font-mono text-teal-400 mt-0.5">
                                ₹{previewSummary.totalCreditAmount}
                              </p>
                            </div>
                        </div>

                        {/* Statement Reconciliation Banner */}
                        {reconciliation && (
                          <div className="p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                                <Scale className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                                Statement Reconciliation Analysis
                              </span>
                              {reconciliation.hasDiscrepancy ? (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-500/10 text-amber-400 border border-amber-500/30">
                                  <ShieldAlert className="w-3.5 h-3.5" />
                                  Discrepancy: ₹{reconciliation.discrepancyAmount}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Fully Reconciled
                                </span>
                              )}
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
                              <div>
                                <span className="text-slate-500 block text-[10px] uppercase">Opening Balance</span>
                                <span className="text-slate-300 font-semibold">
                                  ₹{reconciliation.statementOpeningBalance || '—'}
                                </span>
                              </div>
                              <div>
                                <span className="text-slate-500 block text-[10px] uppercase">Net Statement Change</span>
                                <span className="text-slate-300 font-semibold">
                                  ₹{reconciliation.netStatementChange}
                                </span>
                              </div>
                              <div>
                                <span className="text-slate-500 block text-[10px] uppercase">Projected Ledger</span>
                                <span className="text-slate-300 font-semibold">
                                  ₹{reconciliation.projectedLedgerBalance}
                                </span>
                              </div>
                              <div>
                                <span className="text-slate-500 block text-[10px] uppercase">Statement Closing</span>
                                <span className="text-slate-300 font-semibold">
                                  ₹{reconciliation.statementClosingBalance || '—'}
                                </span>
                              </div>
                            </div>

                            {reconciliation.reconciliationNotes.length > 0 && (
                              <div className="text-[11px] text-slate-400 border-t border-slate-900 pt-2 space-y-1">
                                {reconciliation.reconciliationNotes.map((note, idx) => (
                                  <p key={idx} className="flex items-start gap-1.5">
                                    <Info className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
                                    <span>{note}</span>
                                  </p>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Action Toolbar */}
                        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pt-2">
                          {/* Filter Tabs */}
                          <div className="flex flex-wrap bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-1 text-xs gap-1">
                            <button
                              onClick={() => setPreviewFilter('ALL')}
                              className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${previewFilter === 'ALL'
                                ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400 font-semibold'
                                : 'text-slate-400 hover:text-white'
                                }`}
                            >
                              All ({previewRows.length})
                            </button>
                            <button
                              onClick={() => setPreviewFilter('UNIQUE')}
                              className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${previewFilter === 'UNIQUE'
                                ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400 font-semibold'
                                : 'text-slate-400 hover:text-white'
                                }`}
                            >
                              Unique ({previewSummary.uniqueRows})
                            </button>
                            <button
                              onClick={() => setPreviewFilter('DUPLICATES')}
                              className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${previewFilter === 'DUPLICATES'
                                ? 'bg-amber-500/20 text-amber-400 font-semibold'
                                : 'text-slate-400 hover:text-white'
                                }`}
                            >
                              Duplicates ({previewSummary.exactDuplicates + previewSummary.possibleDuplicates})
                            </button>
                            {(previewSummary.potentialTransfersCount || 0) > 0 && (
                              <button
                                onClick={() => setPreviewFilter('TRANSFERS')}
                                className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${previewFilter === 'TRANSFERS'
                                  ? 'bg-blue-500/20 text-blue-400 font-semibold'
                                  : 'text-slate-400 hover:text-white'
                                  }`}
                              >
                                Transfers ({previewSummary.potentialTransfersCount})
                              </button>
                            )}
                            {(previewSummary.reviewRequiredCount || 0) > 0 && (
                              <button
                                onClick={() => setPreviewFilter('REVIEW')}
                                className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${previewFilter === 'REVIEW'
                                  ? 'bg-purple-500/20 text-purple-400 font-semibold'
                                  : 'text-slate-400 hover:text-white'
                                  }`}
                              >
                                Review Needed ({previewSummary.reviewRequiredCount})
                              </button>
                            )}
                            {previewSummary.invalidRows > 0 && (
                              <button
                                onClick={() => setPreviewFilter('INVALID')}
                                className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${previewFilter === 'INVALID'
                                  ? 'bg-rose-500/20 text-rose-400 font-semibold'
                                  : 'text-slate-400 hover:text-white'
                                  }`}
                              >
                                Invalid ({previewSummary.invalidRows})
                              </button>
                            )}
                          </div>

                          {/* Bulk Buttons */}
                          <div className="flex items-center gap-2">
                            <button
                              onClick={handleSelectAllUnique}
                              className="px-2.5 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-lg transition-colors"
                            >
                              Select All Unique
                            </button>
                            <button
                              onClick={handleSkipAllDuplicates}
                              className="px-2.5 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-lg transition-colors"
                            >
                              Skip Exact Duplicates
                            </button>
                            <button
                              onClick={handleSelectAll}
                              className="px-2.5 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-lg transition-colors"
                            >
                              Select All
                            </button>
                            <button
                              onClick={handleDeselectAll}
                              className="px-2.5 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-lg transition-colors"
                            >
                              Clear All
                            </button>
                          </div>
                        </div>

                        {/* Transactions Table */}
                        <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                          <div className="overflow-x-auto max-h-96">
                            <table className="w-full text-left text-xs text-slate-300">
                              <thead className="bg-white dark:bg-[#111827] text-slate-400 font-semibold border-b border-slate-200 dark:border-slate-800 sticky top-0">
                                <tr>
                                  <th className="py-3 px-3 w-10 text-center">Import</th>
                                  <th className="py-3 px-3">Date</th>
                                  <th className="py-3 px-3">Description & Signals</th>
                                  <th className="py-3 px-3">Classification</th>
                                  <th className="py-3 px-3 text-right">Amount</th>
                                  <th className="py-3 px-3">Category / Transfer Link</th>
                                  <th className="py-3 px-3">Duplicate Status</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-800/60 font-mono">
                                {displayedPreviewRows.map((row) => {
                                  const isImported = row.selectedAction === 'IMPORT';
                                  const isExact = row.duplicateInfo.status === 'EXACT_DUPLICATE';
                                  const isPossible = row.duplicateInfo.status === 'POSSIBLE_DUPLICATE';
                                  const transferConfig = rowTransferMap[row.rowNumber] || { isTransfer: false };

                                  return (
                                    <tr
                                      key={row.rowNumber}
                                      className={`transition-colors ${!row.isValid
                                        ? 'bg-rose-950/10 text-slate-500'
                                        : isImported
                                          ? 'hover:bg-slate-800/30'
                                          : 'opacity-40 hover:opacity-70 bg-slate-900/20'
                                        }`}
                                    >
                                      <td className="py-2.5 px-3 text-center">
                                        <input
                                          type="checkbox"
                                          disabled={!row.isValid}
                                          checked={isImported}
                                          onChange={() => handleToggleRowAction(row.rowNumber)}
                                          className="rounded border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827] text-blue-600 focus:ring-0 cursor-pointer"
                                        />
                                      </td>
                                      <td className="py-2.5 px-3 whitespace-nowrap text-slate-300 font-sans">
                                        {row.dateStr || '—'}
                                      </td>
                                      <td className="py-2.5 px-3 font-sans text-white max-w-[260px]">
                                        <span title={row.description} className="truncate block font-medium">
                                          {row.description}
                                        </span>
                                        {row.bankReference && (
                                          <span className="block text-[10px] text-slate-400 font-mono">
                                            Ref: {row.bankReference}
                                          </span>
                                        )}
                                        {row.potentialTransfer?.isPotentialTransfer && (
                                          <span className="inline-flex items-center gap-1 mt-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-500/10 text-blue-400 border border-blue-500/30">
                                            <ArrowRightLeft className="w-3 h-3" />
                                            Transfer: {row.potentialTransfer.matchedAccountName}
                                          </span>
                                        )}
                                        {row.requiresReview && row.reviewReason && (
                                          <span className="inline-flex items-center gap-1 mt-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-purple-500/10 text-purple-400 border border-purple-500/30">
                                            <AlertTriangle className="w-3 h-3" />
                                            {row.reviewReason}
                                          </span>
                                        )}
                                      </td>
                                      <td className="py-2.5 px-3 whitespace-nowrap font-sans">
                                        <span
                                          className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${row.classification === 'BILL_PAYMENT'
                                            ? 'bg-purple-500/10 text-purple-400 border border-purple-500/30'
                                            : row.classification === 'REFUND'
                                              ? 'bg-blue-500/10 text-blue-400 border border-blue-500/30'
                                              : row.classification === 'CASHBACK'
                                                ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/30'
                                                : row.classification === 'INTERNAL_TRANSFER'
                                                  ? 'bg-blue-500/10 text-blue-400 border border-blue-500/30'
                                                  : row.type === 'EXPENSE'
                                                    ? 'bg-rose-500/10 text-rose-400'
                                                    : 'bg-emerald-500/10 text-emerald-400'
                                            }`}
                                        >
                                          {row.classification?.replace('_', ' ') || row.type}
                                        </span>
                                      </td>
                                      <td
                                        className={`py-2.5 px-3 text-right font-bold whitespace-nowrap ${row.type === 'EXPENSE' ? 'text-rose-400' : 'text-emerald-400'
                                          }`}
                                      >
                                        ₹{row.amount}
                                      </td>
                                      <td className="py-2.5 px-3 font-sans space-y-1">
                                        {transferConfig.isTransfer ? (
                                          <div className="space-y-1">
                                            <CustomSelect
                                              value={transferConfig.linkedAccountId || ''}
                                              onChange={(e) =>
                                                setRowTransferMap((prev) => ({
                                                  ...prev,
                                                  [row.rowNumber]: {
                                                    isTransfer: true,
                                                    linkedAccountId: e.target.value,
                                                  },
                                                }))
                                              }
                                              className="bg-blue-950/40 border border-blue-500/40 rounded-lg px-2 py-1 text-[11px] text-blue-200 focus:outline-none max-w-[140px] truncate"
                                            >
                                              <option value="">-- Select Destination Account --</option>
                                              {otherAccounts.map((a) => (
                                                <option key={a._id} value={a._id}>
                                                  {a.name}
                                                </option>
                                              ))}
                                            </CustomSelect>
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setRowTransferMap((prev) => ({
                                                  ...prev,
                                                  [row.rowNumber]: { isTransfer: false },
                                                }))
                                              }
                                              className="text-[10px] text-slate-400 hover:text-white block"
                                            >
                                              Change to standard expense/income
                                            </button>
                                          </div>
                                        ) : (
                                          <div className="space-y-1">
                                            <CustomSelect
                                              disabled={!row.isValid}
                                              value={rowCategoryMap[row.rowNumber] || ''}
                                              onChange={(e) =>
                                                setRowCategoryMap((prev) => ({
                                                  ...prev,
                                                  [row.rowNumber]: e.target.value,
                                                }))
                                              }
                                              className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-2 py-1 text-xs text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-600 max-w-[130px] truncate"
                                            >
                                              <option value="">Uncategorized</option>
                                              {categories
                                                .filter(
                                                  (c) =>
                                                    (row.type === 'EXPENSE' && c.type === 'EXPENSE') ||
                                                    (row.type === 'INCOME' && c.type === 'INCOME') ||
                                                    row.type === 'REFUND'
                                                )
                                                .map((c) => (
                                                  <option key={c._id} value={c._id}>
                                                    {c.name}
                                                  </option>
                                                ))}
                                            </CustomSelect>
                                            {otherAccounts.length > 0 && (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  setRowTransferMap((prev) => ({
                                                    ...prev,
                                                    [row.rowNumber]: {
                                                      isTransfer: true,
                                                      linkedAccountId:
                                                        row.potentialTransfer?.matchedAccountId ||
                                                        otherAccounts[0]._id,
                                                    },
                                                  }))
                                                }
                                                className="text-[10px] text-blue-400 hover:underline block"
                                              >
                                                Link as internal transfer
                                              </button>
                                            )}
                                          </div>
                                        )}
                                      </td>
                                      <td className="py-2.5 px-3 font-sans">
                                        {isExact ? (
                                          <div
                                            title={row.duplicateInfo.reason}
                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-500/10 text-amber-400 border border-amber-500/30"
                                          >
                                            <AlertTriangle className="w-3 h-3 shrink-0" />
                                            Exact Duplicate
                                          </div>
                                        ) : isPossible ? (
                                          <div
                                            title={row.duplicateInfo.reason}
                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-blue-500/10 text-blue-400 border border-blue-500/30"
                                          >
                                            <Info className="w-3 h-3 shrink-0" />
                                            Possible Match
                                          </div>
                                        ) : row.isValid ? (
                                          <span className="text-[10px] text-emerald-400 font-semibold flex items-center gap-1">
                                            <Check className="w-3 h-3" /> New
                                          </span>
                                        ) : (
                                          <span
                                            title={row.validationError}
                                            className="text-[10px] text-rose-400 font-semibold"
                                          >
                                            Invalid
                                          </span>
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>

                        {/* Bottom Commit Action Bar */}
                        <div className="flex flex-col sm:flex-row justify-between items-center gap-4 pt-4 border-t border-slate-800">
                          <div className="text-xs text-slate-400">
                            Ready to import <span className="font-bold text-white">{selectedImportCount}</span> of{' '}
                            <span className="font-bold text-white">{previewRows.length}</span> transactions.
                          </div>

                          <div className="flex items-center gap-3 w-full sm:w-auto">
                            <button
                              onClick={() => setWizardStep(3)}
                              className="px-4 py-2 border border-slate-800 hover:bg-slate-800 text-slate-300 font-medium rounded-xl text-sm"
                            >
                              Back
                            </button>
                            <button
                              disabled={selectedImportCount === 0 || isCommitting}
                              onClick={handleConfirmImport}
                              className="flex-1 sm:flex-none px-6 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold rounded-xl text-sm flex items-center justify-center gap-2 transition-all shadow-lg shadow-blue-600/20"
                            >
                              {isCommitting ? (
                                <>
                                  <RefreshCw className="w-4 h-4 animate-spin" />
                                  Writing to Ledger...
                                </>
                              ) : (
                                <>
                                  Confirm & Import {selectedImportCount} Transactions
                                  <ArrowRight className="w-4 h-4" />
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      </div>
            )}

                      {/* STEP 5: COMPLETED */}
                      {wizardStep === 5 && commitResult && (
                        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-8 sm:p-12 text-center space-y-6">
                          <div className="w-16 h-16 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 flex items-center justify-center mx-auto shadow-lg shadow-blue-600/10 animate-in zoom-in">
                            <CheckCircle2 className="w-8 h-8" />
                          </div>

                          <div className="space-y-1">
                            <h2 className="text-2xl font-bold text-white">Statement Import Completed!</h2>
                            <p className="text-sm text-slate-400">
                              Your transactions and internal transfers have been successfully recorded in the financial ledger
                              and account balances have been updated atomically.
                            </p>
                          </div>

                          {/* Result Metrics */}
                          <div className="max-w-md mx-auto grid grid-cols-3 gap-3 p-4 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl">
                            <div>
                              <span className="text-[10px] uppercase font-semibold text-slate-400">Imported</span>
                              <p className="text-xl font-bold font-mono text-emerald-400 mt-0.5">
                                {commitResult.importedRows}
                              </p>
                            </div>
                            <div>
                              <span className="text-[10px] uppercase font-semibold text-slate-400">Skipped</span>
                              <p className="text-xl font-bold font-mono text-slate-400 mt-0.5">
                                {commitResult.skippedRows}
                              </p>
                            </div>
                            <div>
                              <span className="text-[10px] uppercase font-semibold text-slate-400">New Balance</span>
                              <p className="text-xl font-bold font-mono text-white mt-0.5">
                                ₹{commitResult.currentAccountBalance}
                              </p>
                            </div>
                          </div>

                          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-4">
                            <Link
                              href="/transactions"
                              className="w-full sm:w-auto px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl text-sm transition-colors shadow-lg shadow-blue-600/20"
                            >
                              View in Transactions Ledger
                            </Link>
                            <button
                              onClick={handleResetWizard}
                              className="w-full sm:w-auto px-6 py-2.5 border border-slate-800 hover:bg-slate-800 text-slate-300 font-medium rounded-xl text-sm transition-colors"
                            >
                              Import Another Statement
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
}

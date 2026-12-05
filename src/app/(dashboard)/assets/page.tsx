'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Plus,
  RefreshCw,
  Briefcase,
  Edit3,
  Archive,
  AlertCircle,
} from 'lucide-react';
import { AssetType, Currency } from '@/types/enums';
import { AssetItem } from '@/types/investment';
import { MoneyUtil } from '@/lib/utils/money';
import { CustomSelect } from '@/components/ui/CustomSelect';

const ASSET_TYPE_LABELS: Record<AssetType, string> = {
  [AssetType.REAL_ESTATE]: 'Real Estate',
  [AssetType.PHYSICAL_GOLD]: 'Physical Gold',
  [AssetType.DIGITAL_GOLD]: 'Digital Gold',
  [AssetType.RETIREMENT_EPF]: 'EPF',
  [AssetType.RETIREMENT_PPF]: 'PPF',
  [AssetType.RETIREMENT_NPS]: 'NPS',
  [AssetType.FIXED_DEPOSIT]: 'Fixed Deposit',
  [AssetType.OTHER]: 'Other Asset',
};

export default function AssetsPage() {
  const [assets, setAssets] = useState<AssetItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [assetType, setAssetType] = useState<AssetType>(AssetType.REAL_ESTATE);
  const [cost, setCost] = useState('');
  const [valuation, setValuation] = useState('');
  const [acqDate, setAcqDate] = useState('2026-01-01');
  const [institution, setInstitution] = useState('');

  const [valAsset, setValAsset] = useState<AssetItem | null>(null);
  const [newVal, setNewVal] = useState('');
  const [archiveId, setArchiveId] = useState<string | null>(null);

  const fetchAssets = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/assets');
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || 'Failed to load assets.');
      }
      setAssets(json.data.assets || []);
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load assets.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      if (!cancelled) await fetchAssets();
    }
    init();
    return () => {
      cancelled = true;
    };
  }, [fetchAssets]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/v1/assets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          assetType,
          acquisitionDate: acqDate,
          acquisitionCost: cost,
          currentValuation: valuation || cost,
          institutionName: institution || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || 'Failed to create asset.');
      }
      setShowCreate(false);
      setName('');
      setCost('');
      setValuation('');
      setInstitution('');
      await fetchAssets();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to create asset.');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateValuation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valAsset) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/assets/${valAsset.id}/valuation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentValuation: newVal }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || 'Failed to update valuation.');
      }
      setValAsset(null);
      await fetchAssets();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to update valuation.');
    } finally {
      setBusy(false);
    }
  };

  const handleArchiveConfirm = async () => {
    if (!archiveId) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/assets/${archiveId}`, { method: 'DELETE' });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || 'Archive failed.');
      }
      setArchiveId(null);
      await fetchAssets();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Archive failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="px-3.5 py-4 sm:p-6 lg:p-8 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:pb-8 max-w-7xl mx-auto w-full min-w-0 space-y-8">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-slate-800 pb-6">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
            Physical, Retirement & Alternative Assets
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Track real estate, gold, EPF/PPF/NPS, and manually valued holdings with preserved valuation history
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              setIsLoading(true);
              fetchAssets();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => {
              setAcqDate(new Date().toISOString().split('T')[0]);
              setShowCreate(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
          >
            <Plus className="w-4 h-4" />
            Add Asset
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {assets.length === 0 && !isLoading ? (
        <div className="p-12 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-center space-y-4">
          <Briefcase className="w-10 h-10 text-blue-600 dark:text-blue-400 mx-auto" />
          <div>
            <h2 className="text-lg font-bold text-white">No Tracked Assets Yet</h2>
            <p className="text-xs text-slate-400 mt-1">
              Add your EPF, PPF, NPS, physical gold, or property estimates to include them in Net Worth.
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {assets.map((a) => (
            <div
              key={a.id}
              className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-3"
            >
              <div className="flex items-start justify-between">
                <div>
                  <h3 className="text-sm font-bold text-white">{a.name}</h3>
                  <p className="text-xs text-slate-400">
                    {ASSET_TYPE_LABELS[a.assetType]}
                    {a.institutionName ? ` • ${a.institutionName}` : ''}
                  </p>
                </div>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">
                  Est. Value
                </span>
              </div>

              <div className="flex items-baseline justify-between">
                <div>
                  <span className="text-[11px] text-slate-400 block">Current Valuation</span>
                  <p className="text-lg font-bold text-white font-mono">
                    {MoneyUtil.format(a.currentValuation, a.currency || Currency.INR)}
                  </p>
                </div>
                <div className="text-right">
                  <span className="text-[11px] text-slate-400 block">Cost</span>
                  <p className="text-xs font-mono text-slate-300">
                    {MoneyUtil.format(a.acquisitionCost, a.currency || Currency.INR)}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-800/70 text-xs">
                <span className="text-[11px] text-slate-400">
                  {a.valuationHistory.length} valuation(s)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setValAsset(a);
                      setNewVal(a.currentValuation);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 text-slate-200 text-[11px]"
                  >
                    <Edit3 className="w-3 h-3" />
                    Revalue
                  </button>
                  <button
                    type="button"
                    onClick={() => setArchiveId(a.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/10 text-rose-300 text-[11px]"
                  >
                    <Archive className="w-3 h-3" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create Asset Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/35 dark:bg-black/60 backdrop-blur-sm p-0 sm:p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <h2 className="text-lg font-bold text-white">Add Tracked Asset</h2>
            <form onSubmit={handleCreate} className="space-y-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Asset Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. EPF Corpus"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Asset Type</label>
                  <CustomSelect
                    value={assetType}
                    onChange={(e) => setAssetType(e.target.value as AssetType)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
                  >
                    {Object.values(AssetType).map((t) => (
                      <option key={t} value={t}>
                        {ASSET_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </CustomSelect>
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Institution (Opt.)</label>
                  <input
                    type="text"
                    value={institution}
                    onChange={(e) => setInstitution(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Acquisition Cost</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={cost}
                    onChange={(e) => setCost(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Current Valuation</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={valuation}
                    onChange={(e) => setValuation(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Acquisition Date</label>
                <input
                  type="date"
                  required
                  value={acqDate}
                  onChange={(e) => setAcqDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold"
                >
                  {busy ? 'Saving...' : 'Add Asset'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Revalue Asset Modal */}
      {valAsset && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/35 dark:bg-black/60 backdrop-blur-sm p-0 sm:p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <h2 className="text-base font-bold text-white">Update Valuation — {valAsset.name}</h2>
            <form onSubmit={handleUpdateValuation} className="space-y-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">New Estimated Valuation</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={newVal}
                  onChange={(e) => setNewVal(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white font-mono"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setValAsset(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold"
                >
                  Save Valuation
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Archive Confirmation */}
      {archiveId && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/35 dark:bg-black/60 backdrop-blur-sm p-0 sm:p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <h3 className="text-base font-bold text-white">Archive Asset?</h3>
            <p className="text-xs text-slate-400">
              Archived assets are excluded from active Net Worth while preserving valuation history.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setArchiveId(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleArchiveConfirm}
                className="px-4 py-2 rounded-xl bg-rose-500 text-white text-xs font-bold"
              >
                Archive
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

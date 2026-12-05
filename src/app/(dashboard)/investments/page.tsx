'use client';

import React, { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  Plus,
  RefreshCw,
  TrendingUp,
  Search,
  AlertCircle,
  Edit3,
  ArrowUpDown,
  RotateCcw,
} from 'lucide-react';
import {
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  Tooltip,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
} from 'recharts';
import {
  CostBasisMethod,
  Currency,
  InvestmentAssetClass,
  InvestmentInstrumentType,
  InvestmentTransactionType,
} from '@/types/enums';
import {
  InvestmentHoldingItem,
  InvestmentTransactionItem,
  InvestmentValuationItem,
  PortfolioAnalyticsData,
} from '@/types/investment';
import { MoneyUtil } from '@/lib/utils/money';
import { CustomSelect } from '@/components/ui/CustomSelect';

interface AccountOption {
  _id: string;
  name: string;
  currency: Currency;
  isArchived?: boolean;
}

const ALLOCATION_COLORS = ['#10B981', '#0EA5E9', '#F59E0B', '#A855F7', '#EC4899'];

const emptySubscribe = () => () => { };

function AllocationTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ name?: string; value?: number }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0];
  return (
    <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs shadow-xl">
      <p className="font-semibold text-white">{item.name}</p>
      <p className="text-emerald-400 font-mono">
        {MoneyUtil.format(String(item.value ?? 0), Currency.INR)}
      </p>
    </div>
  );
}

export default function InvestmentsPage() {
  const isMounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const [holdings, setHoldings] = useState<InvestmentHoldingItem[]>([]);
  const [analytics, setAnalytics] = useState<PortfolioAnalyticsData | null>(null);
  const [recentTxs, setRecentTxs] = useState<InvestmentTransactionItem[]>([]);
  const [accounts, setAccounts] = useState<AccountOption[]>([]);

  const [selectedHolding, setSelectedHolding] = useState<{
    holding: InvestmentHoldingItem;
    transactions: InvestmentTransactionItem[];
    valuations: InvestmentValuationItem[];
  } | null>(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [assetClassFilter, setAssetClassFilter] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<'value' | 'return'>('value');

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Add Holding Modal
  const [showAddHolding, setShowAddHolding] = useState(false);
  const [hName, setHName] = useState('');
  const [hAssetClass, setHAssetClass] = useState<InvestmentAssetClass>(InvestmentAssetClass.EQUITY);
  const [hInstType, setHInstType] = useState<InvestmentInstrumentType>(InvestmentInstrumentType.STOCK);
  const [hSymbol, setHSymbol] = useState('');
  const [hCostMethod, setHCostMethod] = useState<CostBasisMethod>(CostBasisMethod.WEIGHTED_AVERAGE);
  const [hAccountId, setHAccountId] = useState('');
  const [hAcqDate, setHAcqDate] = useState('2026-11-01');
  const [hPrice, setHPrice] = useState('100');

  // Record Transaction Modal
  const [txHolding, setTxHolding] = useState<InvestmentHoldingItem | null>(null);
  const [txType, setTxType] = useState<InvestmentTransactionType>(InvestmentTransactionType.BUY);
  const [txDate, setTxDate] = useState('2026-11-15');
  const [txQty, setTxQty] = useState('10');
  const [txPrice, setTxPrice] = useState('100');
  const [txFees, setTxFees] = useState('0');
  const [txAccountId, setTxAccountId] = useState('');

  // Valuation Modal
  const [valHolding, setValHolding] = useState<InvestmentHoldingItem | null>(null);
  const [valPrice, setValPrice] = useState('');

  const fetchAll = useCallback(async () => {
    try {
      const [portRes, accRes] = await Promise.all([
        fetch('/api/v1/investments/portfolio'),
        fetch('/api/v1/accounts'),
      ]);
      const [portJson, accJson] = await Promise.all([portRes.json(), accRes.json()]);

      if (!portRes.ok || !portJson.success) {
        throw new Error(portJson?.error?.message || 'Failed to load investments.');
      }
      setHoldings(portJson.data.holdings || []);
      setAnalytics(portJson.data.analytics || null);
      setRecentTxs(portJson.data.recentTransactions || []);

      if (accRes.ok && accJson.success) {
        setAccounts((accJson.data.accounts || []).filter((a: AccountOption) => !a.isArchived));
      }
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load investments.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      if (!cancelled) await fetchAll();
    }
    init();
    return () => {
      cancelled = true;
    };
  }, [fetchAll]);

  const loadHoldingDetail = async (id: string) => {
    try {
      const res = await fetch(`/api/v1/investments/holdings/${id}`);
      const json = await res.json();
      if (res.ok && json.success) {
        setSelectedHolding(json.data);
      }
    } catch {
      // ignore transient
    }
  };

  const handleCreateHolding = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/v1/investments/holdings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          investmentName: hName,
          assetClass: hAssetClass,
          instrumentType: hInstType,
          symbol: hSymbol || undefined,
          costBasisMethod: hCostMethod,
          accountId: hAccountId || null,
          acquisitionDate: hAcqDate,
          currentPrice: hPrice || '0',
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || 'Failed to create holding.');
      }
      setShowAddHolding(false);
      setHName('');
      setHSymbol('');
      await fetchAll();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to create holding.');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!txHolding) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/v1/investments/transactions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          holdingId: txHolding.id,
          accountId: txAccountId || txHolding.accountId || null,
          transactionType: txType,
          transactionDate: txDate,
          quantity: txQty || '0',
          unitPrice: txPrice || '0',
          fees: txFees || '0',
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || 'Transaction failed.');
      }
      const targetId = txHolding.id;
      setTxHolding(null);
      await fetchAll();
      await loadHoldingDetail(targetId);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Transaction failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateValuation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valHolding) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/investments/holdings/${valHolding.id}/valuations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          unitPrice: valPrice,
          valuationSource: 'MANUAL',
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || 'Valuation update failed.');
      }
      const targetId = valHolding.id;
      setValHolding(null);
      await fetchAll();
      await loadHoldingDetail(targetId);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Valuation update failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleReverseTx = async (txId: string, holdingId: string) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/investments/transactions/${txId}/reverse`, {
        method: 'POST',
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json?.error?.message || 'Reversal failed.');
      }
      await fetchAll();
      await loadHoldingDetail(holdingId);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Reversal failed.');
    } finally {
      setBusy(false);
    }
  };

  const filteredHoldings = useMemo(() => {
    return holdings
      .filter((h) => {
        if (assetClassFilter !== 'ALL' && h.assetClass !== assetClassFilter) return false;
        if (
          searchTerm.trim() &&
          !h.investmentName.toLowerCase().includes(searchTerm.toLowerCase()) &&
          !(h.symbol || '').toLowerCase().includes(searchTerm.toLowerCase())
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) =>
        sortBy === 'return'
          ? b.unrealizedReturnPercentage - a.unrealizedReturnPercentage
          : Number(b.currentValue) - Number(a.currentValue)
      );
  }, [holdings, assetClassFilter, searchTerm, sortBy]);

  const primaryCurrency = analytics?.currency || Currency.INR;

  return (
    <div className="px-3.5 py-4 sm:p-6 lg:p-8 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:pb-8 max-w-7xl mx-auto w-full min-w-0 space-y-8">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-slate-800 pb-6">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
            Investments & Portfolio
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Track equities, mutual funds, fixed income, retirement holdings, and realized vs unrealized returns
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              setIsLoading(true);
              fetchAll();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-white"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => {
              setHAcqDate(new Date().toISOString().split('T')[0]);
              setHAccountId(accounts[0]?._id || '');
              setShowAddHolding(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-lg shadow-blue-600/20"
          >
            <Plus className="w-4 h-4" />
            Add Holding
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center justify-between p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{error}</span>
          </div>
        </div>
      )}

      {/* Portfolio KPI Cards */}
      {analytics && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <div className="p-4 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Current Valuation
            </span>
            <p className="mt-1.5 text-xl font-bold text-white font-mono">
              {MoneyUtil.format(analytics.totalCurrentValue, primaryCurrency)}
            </p>
            <p className="mt-1 text-[10px] text-slate-400">Manual / latest valuation</p>
          </div>
          <div className="p-4 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Invested Cost Basis
            </span>
            <p className="mt-1.5 text-xl font-bold text-slate-200 font-mono">
              {MoneyUtil.format(analytics.totalInvestedCostBasis, primaryCurrency)}
            </p>
          </div>
          <div className="p-4 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Unrealized Gain/Loss
            </span>
            <p
              className={`mt-1.5 text-xl font-bold font-mono ${Number(analytics.totalUnrealizedGainLoss) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
            >
              {MoneyUtil.format(analytics.totalUnrealizedGainLoss, primaryCurrency)}
            </p>
            <p className="mt-1 text-[10px] text-slate-400">
              {analytics.totalUnrealizedReturnPercentage.toFixed(2)}% (Estimate)
            </p>
          </div>
          <div className="p-4 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Realized Gain/Loss
            </span>
            <p
              className={`mt-1.5 text-xl font-bold font-mono ${Number(analytics.totalRealizedGainLoss) >= 0 ? 'text-sky-400' : 'text-rose-400'
                }`}
            >
              {MoneyUtil.format(analytics.totalRealizedGainLoss, primaryCurrency)}
            </p>
            <p className="mt-1 text-[10px] text-slate-400">From completed sales</p>
          </div>
          <div className="p-4 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Investment Income
            </span>
            <p
              className={`mt-1.5 text-xl font-bold font-mono ${Number(analytics.totalInvestmentIncome) > 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-slate-900 dark:text-slate-100'
                }`}
            >
              {MoneyUtil.format(analytics.totalInvestmentIncome, primaryCurrency)}
            </p>
            <p className="mt-1 text-[10px] text-slate-400">Dividends & interest credited</p>
          </div>
        </div>
      )}

      {/* Charts Row */}
      {analytics && analytics.allocations.length > 0 && isMounted && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
              Asset Class Allocation
            </h2>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={analytics.allocations.map((a) => ({
                      name: a.label,
                      value: Number(a.marketValue),
                    }))}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={52}
                    outerRadius={80}
                    paddingAngle={3}
                  >
                    {analytics.allocations.map((entry, idx) => (
                      <Cell
                        key={entry.assetClass}
                        fill={ALLOCATION_COLORS[idx % ALLOCATION_COLORS.length]}
                      />
                    ))}
                  </Pie>
                  <Tooltip content={<AllocationTooltip />} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              {analytics.allocations.map((a, idx) => (
                <div key={a.assetClass} className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-slate-300">
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{
                        backgroundColor: ALLOCATION_COLORS[idx % ALLOCATION_COLORS.length],
                      }}
                    />
                    {a.label}
                  </span>
                  <span className="font-mono text-white">{a.percentage}%</span>
                </div>
              ))}
            </div>
          </div>

          <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
              Portfolio Valuation Trend
            </h2>
            {analytics.performanceHistory.length === 0 ? (
              <div className="h-56 flex items-center justify-center text-xs text-slate-400">
                Record manual valuation snapshots on holdings to plot historical performance.
              </div>
            ) : (
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={analytics.performanceHistory.map((p) => ({
                      date: p.date,
                      value: Number(p.marketValue),
                      cost: Number(p.costBasis),
                    }))}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="date" tick={{ fill: '#94a3b8', fontSize: 11 }} />
                    <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} />
                    <Tooltip content={<AllocationTooltip />} />
                    <Area
                      type="monotone"
                      dataKey="value"
                      stroke="#10B981"
                      fill="#10B98122"
                      strokeWidth={2}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Filter & Holdings Table */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search holdings or symbol..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <CustomSelect
              value={assetClassFilter}
              onChange={(e) => setAssetClassFilter(e.target.value)}
              className="px-3 py-2 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
            >
              <option value="ALL">All Asset Classes</option>
              {Object.values(InvestmentAssetClass).map((ac) => (
                <option key={ac} value={ac}>
                  {ac.replace('_', ' ')}
                </option>
              ))}
            </CustomSelect>
            <button
              type="button"
              onClick={() => setSortBy((s) => (s === 'value' ? 'return' : 'value'))}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200"
            >
              <ArrowUpDown className="w-3.5 h-3.5" />
              Sort: {sortBy === 'value' ? 'Market Value' : 'Return %'}
            </button>
          </div>
        </div>

        {filteredHoldings.length === 0 ? (
          <div className="p-10 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-center space-y-3">
            <TrendingUp className="w-8 h-8 text-blue-600 dark:text-blue-400 mx-auto" />
            <h3 className="text-base font-bold text-white">No Investment Holdings Found</h3>
            <p className="text-xs text-slate-400">
              Add a stock, mutual fund, FD, or retirement holding to start tracking cost basis and returns.
            </p>
          </div>
        ) : (
          <>
            {/* Mobile Holding Cards */}
            <div className="md:hidden space-y-3">
              {filteredHoldings.map((h) => (
                <div
                  key={h.id}
                  onClick={() => loadHoldingDetail(h.id)}
                  className="p-4 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-3 cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-white text-sm truncate">
                        {h.investmentName}{' '}
                        {h.symbol && (
                          <span className="text-[11px] text-slate-400 font-mono">({h.symbol})</span>
                        )}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {h.assetClass.replace('_', ' ')} • Qty {h.quantity}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-mono font-bold text-white text-sm">
                        {MoneyUtil.format(h.currentValue, h.currency)}
                      </p>
                      <p
                        className={`font-mono text-xs font-semibold ${Number(h.unrealizedGainLoss) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                      >
                        {MoneyUtil.format(h.unrealizedGainLoss, h.currency)} ({h.unrealizedReturnPercentage.toFixed(1)}%)
                      </p>
                    </div>
                  </div>
                  <div
                    className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/70 text-xs"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <span className="text-slate-400 font-mono">
                      Cost: {MoneyUtil.format(h.totalCostBasis, h.currency)}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setTxHolding(h);
                          setTxDate(new Date().toISOString().split('T')[0]);
                          setTxAccountId(h.accountId || accounts[0]?._id || '');
                        }}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400 font-semibold cursor-pointer"
                      >
                        Buy/Sell
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setValHolding(h);
                          setValPrice(h.currentPrice);
                        }}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-800 text-slate-200 cursor-pointer"
                      >
                        Price
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Holdings Table */}
            <div className="hidden md:block overflow-x-auto rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-[11px] text-slate-400 uppercase">
                    <th className="py-3 px-4">Holding</th>
                    <th className="py-3 px-3 text-right">Qty</th>
                    <th className="py-3 px-3 text-right">Avg Cost</th>
                    <th className="py-3 px-3 text-right">Cost Basis</th>
                    <th className="py-3 px-3 text-right">Current Value</th>
                    <th className="py-3 px-3 text-right">Unrealized</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {filteredHoldings.map((h) => (
                    <tr
                      key={h.id}
                      onClick={() => loadHoldingDetail(h.id)}
                      className="hover:bg-slate-800/40 cursor-pointer"
                    >
                      <td className="py-3 px-4">
                        <p className="font-semibold text-white">
                          {h.investmentName}{' '}
                          {h.symbol && (
                            <span className="text-[10px] text-slate-400 font-mono">({h.symbol})</span>
                          )}
                        </p>
                        <p className="text-[10px] text-slate-400">
                          {h.assetClass.replace('_', ' ')} • {h.costBasisMethod}
                        </p>
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-slate-200">{h.quantity}</td>
                      <td className="py-3 px-3 text-right font-mono text-slate-300">
                        {MoneyUtil.format(h.averageCost, h.currency)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-slate-300">
                        {MoneyUtil.format(h.totalCostBasis, h.currency)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold text-white">
                        {MoneyUtil.format(h.currentValue, h.currency)}
                      </td>
                      <td
                        className={`py-3 px-3 text-right font-mono font-semibold ${Number(h.unrealizedGainLoss) >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                      >
                        {MoneyUtil.format(h.unrealizedGainLoss, h.currency)} (
                        {h.unrealizedReturnPercentage.toFixed(1)}%)
                      </td>
                      <td
                        className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setTxHolding(h);
                            setTxDate(new Date().toISOString().split('T')[0]);
                            setTxAccountId(h.accountId || accounts[0]?._id || '');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400 font-semibold"
                        >
                          Buy/Sell
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setValHolding(h);
                            setValPrice(h.currentPrice);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-200"
                        >
                          <Edit3 className="w-3 h-3 inline mr-1" />
                          Price
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Selected Holding Details */}
      {selectedHolding && (
        <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div>
              <h3 className="text-base font-bold text-white">
                {selectedHolding.holding.investmentName} — Details & History
              </h3>
              <p className="text-xs text-slate-400">
                Realized Gain/Loss:{' '}
                {MoneyUtil.format(
                  selectedHolding.holding.realizedGainLoss,
                  selectedHolding.holding.currency
                )}
                {selectedHolding.holding.xirrPercentage !== null &&
                  selectedHolding.holding.xirrPercentage !== undefined &&
                  ` • Est. XIRR: ${selectedHolding.holding.xirrPercentage}% p.a.`}
              </p>
            </div>
          </div>
          <div className="divide-y divide-slate-800/60 text-xs">
            {selectedHolding.transactions.map((t) => (
              <div key={t.id} className="py-2.5 flex items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-white">{t.transactionType}</span>
                  <span className="ml-2 text-slate-400">
                    {new Date(t.transactionDate).toLocaleDateString('en-IN')} • Qty: {t.quantity} @{' '}
                    {MoneyUtil.format(t.unitPrice, t.currency)}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-mono text-white">
                    {MoneyUtil.format(t.netAmount, t.currency)}
                  </span>
                  {t.status === 'COMPLETED' ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleReverseTx(t.id, t.holdingId)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 text-slate-300"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Reverse
                    </button>
                  ) : (
                    <span className="text-rose-400 font-semibold">REVERSED</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Recent Investment Transactions */}
      {recentTxs.length > 0 && !selectedHolding && (
        <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 space-y-3">
          <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
            Recent Investment Activity
          </h3>
          <div className="divide-y divide-slate-800/60 text-xs">
            {recentTxs.slice(0, 8).map((t) => (
              <div key={t.id} className="py-2 flex items-center justify-between">
                <span>
                  <strong className="text-white">{t.holdingName}</strong> • {t.transactionType}
                </span>
                <span className="font-mono text-slate-200">
                  {MoneyUtil.format(t.netAmount, t.currency)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Add Holding Modal */}
      {showAddHolding && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/35 dark:bg-black/60 backdrop-blur-sm p-0 sm:p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <h2 className="text-lg font-bold text-white">Add Investment Holding</h2>
            <form onSubmit={handleCreateHolding} className="space-y-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Investment Name</label>
                <input
                  type="text"
                  required
                  value={hName}
                  onChange={(e) => setHName(e.target.value)}
                  placeholder="e.g. Nifty 50 Index Fund"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Asset Class</label>
                  <CustomSelect
                    value={hAssetClass}
                    onChange={(e) => setHAssetClass(e.target.value as InvestmentAssetClass)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
                  >
                    {Object.values(InvestmentAssetClass).map((ac) => (
                      <option key={ac} value={ac}>
                        {ac.replace('_', ' ')}
                      </option>
                    ))}
                  </CustomSelect>
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Instrument Type</label>
                  <CustomSelect
                    value={hInstType}
                    onChange={(e) => setHInstType(e.target.value as InvestmentInstrumentType)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
                  >
                    {Object.values(InvestmentInstrumentType).map((it) => (
                      <option key={it} value={it}>
                        {it.replace('_', ' ')}
                      </option>
                    ))}
                  </CustomSelect>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Symbol (Optional)</label>
                  <input
                    type="text"
                    value={hSymbol}
                    onChange={(e) => setHSymbol(e.target.value)}
                    placeholder="e.g. RELIANCE"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Cost Basis Method</label>
                  <CustomSelect
                    value={hCostMethod}
                    onChange={(e) => setHCostMethod(e.target.value as CostBasisMethod)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
                  >
                    <option value={CostBasisMethod.WEIGHTED_AVERAGE}>Weighted Average</option>
                    <option value={CostBasisMethod.FIFO}>FIFO</option>
                  </CustomSelect>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Default Bank Account</label>
                  <CustomSelect
                    value={hAccountId}
                    onChange={(e) => setHAccountId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
                  >
                    <option value="">None (Manual)</option>
                    {accounts.map((a) => (
                      <option key={a._id} value={a._id}>
                        {a.name}
                      </option>
                    ))}
                  </CustomSelect>
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Current Unit Price</label>
                  <input
                    type="number"
                    step="0.0001"
                    min="0"
                    value={hPrice}
                    onChange={(e) => setHPrice(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Acquisition Date</label>
                <input
                  type="date"
                  required
                  value={hAcqDate}
                  onChange={(e) => setHAcqDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowAddHolding(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold"
                >
                  {busy ? 'Saving...' : 'Create Holding'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Record Transaction Modal */}
      {txHolding && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/35 dark:bg-black/60 backdrop-blur-sm p-0 sm:p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <h2 className="text-lg font-bold text-white">
              Record Activity — {txHolding.investmentName}
            </h2>
            <form onSubmit={handleRecordTx} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Activity Type</label>
                  <CustomSelect
                    value={txType}
                    onChange={(e) => setTxType(e.target.value as InvestmentTransactionType)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
                  >
                    {Object.values(InvestmentTransactionType).map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </CustomSelect>
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Date</label>
                  <input
                    type="date"
                    required
                    value={txDate}
                    onChange={(e) => setTxDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Quantity</label>
                  <input
                    type="number"
                    step="0.0001"
                    min="0"
                    value={txQty}
                    onChange={(e) => setTxQty(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Unit Price</label>
                  <input
                    type="number"
                    step="0.0001"
                    min="0"
                    value={txPrice}
                    onChange={(e) => setTxPrice(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Fees</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={txFees}
                    onChange={(e) => setTxFees(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Settlement Bank Account</label>
                <CustomSelect
                  value={txAccountId}
                  onChange={(e) => setTxAccountId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
                >
                  <option value="">None (Non-cash / External)</option>
                  {accounts.map((a) => (
                    <option key={a._id} value={a._id}>
                      {a.name} ({a.currency})
                    </option>
                  ))}
                </CustomSelect>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setTxHolding(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold"
                >
                  {busy ? 'Recording...' : 'Record Transaction'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Update Price Modal */}
      {valHolding && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/35 dark:bg-black/60 backdrop-blur-sm p-0 sm:p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <h2 className="text-base font-bold text-white">
              Update Manual Price — {valHolding.investmentName}
            </h2>
            <form onSubmit={handleUpdateValuation} className="space-y-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  New Market Unit Price ({valHolding.currency})
                </label>
                <input
                  type="number"
                  step="0.0001"
                  min="0"
                  required
                  value={valPrice}
                  onChange={(e) => setValPrice(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm text-slate-900 dark:text-white font-mono"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setValHolding(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold"
                >
                  Save Snapshot
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

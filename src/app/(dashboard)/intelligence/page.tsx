'use client';

import React, { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import {
  BrainCircuit,
  RefreshCw,
  AlertCircle,
  Car,
  Home,
  Package,
  ShieldCheck,
  TrendingUp,
  Lightbulb,
  Calculator,
  Save,
  Trash2,
  AlertTriangle,
  Info,
  ArrowRight,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  AreaChart,
  Area,
} from 'recharts';
import {
  AffordabilityClassification,
  Currency,
  PrepaymentStrategy,
  PurchaseCategory,
  RecommendationPriority,
} from '@/types/enums';
import {
  FinancialHealthReport,
  PurchaseComparisonResponse,
  SavedPurchaseScenarioItem,
  WealthOpportunitiesReport,
} from '@/types/intelligence';
import {
  DebtSimulationData,
  RetirementPlanData,
  SavingsCapacityData,
} from '@/types/goal';
import { MoneyUtil } from '@/lib/utils/money';
import { CustomSelect } from '@/components/ui/CustomSelect';

type ActiveTab = 'overview' | 'purchases' | 'calculators';

interface LoanOption {
  id: string;
  name: string;
  outstandingPrincipal: string;
  currency: Currency;
  status: string;
}

interface DashboardOverviewSnapshot {
  netWorthSummary?: { netWorth: string };
  financialSummary?: { netLiquidPosition: string; currency: Currency };
}

const emptySubscribe = () => () => { };

function getClassificationBadge(cls: AffordabilityClassification): {
  label: string;
  className: string;
} {
  switch (cls) {
    case AffordabilityClassification.COMFORTABLE:
      return {
        label: 'Comfortable',
        className: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
      };
    case AffordabilityClassification.MANAGEABLE:
      return {
        label: 'Manageable',
        className: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
      };
    case AffordabilityClassification.STRETCHED:
      return {
        label: 'Stretched',
        className: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
      };
    case AffordabilityClassification.NOT_RECOMMENDED:
      return {
        label: 'Not Recommended',
        className: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
      };
    case AffordabilityClassification.INSUFFICIENT_DATA:
    default:
      return {
        label: 'Insufficient Data',
        className: 'bg-slate-700/40 text-slate-300 border-slate-600',
      };
  }
}

function getPriorityBadge(priority: RecommendationPriority): string {
  switch (priority) {
    case RecommendationPriority.HIGH:
      return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
    case RecommendationPriority.MEDIUM:
      return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
    case RecommendationPriority.LOW:
    default:
      return 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30';
  }
}

function HealthBarTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload?: { label?: string; pct?: number; explanation?: string } }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const d = payload[0]?.payload;
  if (!d) return null;
  return (
    <div className="max-w-xs p-3 rounded-xl bg-white/95 dark:bg-slate-950/95 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-xs shadow-xl space-y-1">
      <p className="font-semibold text-white">
        {d.label}: {d.pct}%
      </p>
      <p className="text-slate-300">{d.explanation}</p>
    </div>
  );
}

function RetirementTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{
    name?: string;
    value?: number;
    payload?: { age?: number; currency?: Currency };
  }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const age = payload[0]?.payload?.age;
  const currency = payload[0]?.payload?.currency ?? Currency.INR;
  return (
    <div className="p-3 rounded-xl bg-white/95 dark:bg-slate-950/95 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-xs shadow-xl space-y-1">
      <p className="font-semibold text-white">Age {age}</p>
      {payload.map((entry) => (
        <p key={entry.name} className="font-mono text-emerald-300">
          {entry.name}: {MoneyUtil.format(String(entry.value ?? 0), currency)}
        </p>
      ))}
    </div>
  );
}

export default function IntelligencePage() {
  const isMounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Overview, Health & Opportunities
  const [dashSnapshot, setDashSnapshot] = useState<DashboardOverviewSnapshot | null>(null);
  const [healthReport, setHealthReport] = useState<FinancialHealthReport | null>(null);
  const [opportunitiesReport, setOpportunitiesReport] =
    useState<WealthOpportunitiesReport | null>(null);
  const [savingsCapacity, setSavingsCapacity] = useState<SavingsCapacityData | null>(null);
  const [lookbackMonths, setLookbackMonths] = useState<number>(3);

  // Purchase Planner
  const [purchaseCategory, setPurchaseCategory] = useState<PurchaseCategory>(PurchaseCategory.CAR);
  const [scenarioName, setScenarioName] = useState('New Car Plan');
  const [purchasePrice, setPurchasePrice] = useState('1200000');
  const [downPayment, setDownPayment] = useState('300000');
  const [annualInterestRate, setAnnualInterestRate] = useState('9.00');
  const [tenureMonths, setTenureMonths] = useState<number>(60);
  const [regOrStampDuty, setRegOrStampDuty] = useState('0');
  const [processingFees, setProcessingFees] = useState('0');
  const [fuelOrUtilities, setFuelOrUtilities] = useState('6000');
  const [insuranceCost, setInsuranceCost] = useState('2500');
  const [maintenanceCost, setMaintenanceCost] = useState('2000');
  const [parkingOrTax, setParkingOrTax] = useState('0');
  const [purchaseComparison, setPurchaseComparison] =
    useState<PurchaseComparisonResponse | null>(null);
  const [savedScenarios, setSavedScenarios] = useState<SavedPurchaseScenarioItem[]>([]);
  const [simulatingPurchase, setSimulatingPurchase] = useState(false);
  const [savingScenario, setSavingScenario] = useState(false);

  // Interactive Calculators
  const [loans, setLoans] = useState<LoanOption[]>([]);
  const [selectedLoanId, setSelectedLoanId] = useState<string>('');
  const [extraMonthlyPrincipal, setExtraMonthlyPrincipal] = useState('5000');
  const [oneTimePrepayment, setOneTimePrepayment] = useState('25000');
  const [debtStrategy, setDebtStrategy] = useState<PrepaymentStrategy>(
    PrepaymentStrategy.REDUCE_TENURE
  );
  const [debtSimResult, setDebtSimResult] = useState<DebtSimulationData | null>(null);

  const [retCurrentAge, setRetCurrentAge] = useState(30);
  const [retAge, setRetAge] = useState(60);
  const [retLifespan, setRetLifespan] = useState(85);
  const [retAssets, setRetAssets] = useState('500000');
  const [retMonthlyExp, setRetMonthlyExp] = useState('50000');
  const [retInflation, setRetInflation] = useState('6');
  const [retPreReturn, setRetPreReturn] = useState('12');
  const [retPostReturn, setRetPostReturn] = useState('7.5');
  const [retContrib, setRetContrib] = useState('25000');
  const [retPlanResult, setRetPlanResult] = useState<RetirementPlanData | null>(null);
  const [expandedDimensions, setExpandedDimensions] = useState<Record<string, boolean>>({});

  const loadIntelligenceData = useCallback(async (months: number) => {
    try {
      const [dashRes, healthRes, oppRes, capRes, savedRes, loansRes] = await Promise.all([
        fetch('/api/v1/dashboard/overview', { cache: 'no-store' }),
        fetch('/api/v1/intelligence/financial-health', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lookbackMonths: months }),
        }),
        fetch('/api/v1/intelligence/wealth-opportunities', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lookbackMonths: months }),
        }),
        fetch('/api/v1/planning/savings-capacity', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lookbackMonths: months }),
        }),
        fetch('/api/v1/intelligence/purchases', { cache: 'no-store' }),
        fetch('/api/v1/loans', { cache: 'no-store' }),
      ]);

      const [dashJson, healthJson, oppJson, capJson, savedJson, loansJson] = await Promise.all([
        dashRes.json(),
        healthRes.json(),
        oppRes.json(),
        capRes.json(),
        savedRes.json(),
        loansRes.json(),
      ]);

      setError(null);
      if (dashRes.ok && dashJson.success) setDashSnapshot(dashJson.data);
      if (healthRes.ok && healthJson.success) setHealthReport(healthJson.data);
      if (oppRes.ok && oppJson.success) setOpportunitiesReport(oppJson.data);
      if (capRes.ok && capJson.success) setSavingsCapacity(capJson.data);
      if (savedRes.ok && savedJson.success) setSavedScenarios(savedJson.data?.scenarios ?? []);
      if (loansRes.ok && loansJson.success) {
        const activeLoans = ((loansJson.data?.loans ?? []) as LoanOption[]).filter(
          (l) => l.status === 'ACTIVE' || l.status === 'OVERDUE'
        );
        setLoans(activeLoans);
        if (activeLoans.length > 0) {
          setSelectedLoanId((prev) => prev || activeLoans[0].id);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load decision intelligence');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) return loadIntelligenceData(lookbackMonths);
      return undefined;
    });
    return () => {
      cancelled = true;
    };
  }, [loadIntelligenceData, lookbackMonths]);

  const buildPurchaseInputPayload = () => ({
    purchaseCategory,
    name: scenarioName.trim() || `${purchaseCategory} Scenario`,
    purchasePrice: purchasePrice.trim(),
    downPayment: downPayment.trim() || '0',
    annualInterestRate: annualInterestRate.trim() || '9',
    tenureMonths,
    oneTimeCosts: {
      registrationOrStampDuty: regOrStampDuty.trim() || '0',
      processingFees: processingFees.trim() || '0',
      otherOneTime: '0',
    },
    monthlyOwnershipCosts: {
      fuelOrUtilities: fuelOrUtilities.trim() || '0',
      insurance: insuranceCost.trim() || '0',
      maintenance: maintenanceCost.trim() || '0',
      parkingOrPropertyTax: parkingOrTax.trim() || '0',
      otherRecurring: '0',
    },
  });

  const handleAnalyzePurchase = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setSimulatingPurchase(true);
    setError(null);
    try {
      const baseInput = buildPurchaseInputPayload();
      const priceNum = Number(baseInput.purchasePrice) || 0;
      const downNum = Number(baseInput.downPayment) || 0;

      const variants = [
        {
          label: 'Lower Down (-25%)',
          downPayment: String(Math.max(0, Math.round(downNum * 0.75))),
          tenureMonths,
        },
        {
          label: 'Current Plan',
          downPayment: baseInput.downPayment,
          tenureMonths,
        },
        {
          label: 'Higher Down (+33%)',
          downPayment: String(Math.min(priceNum, Math.round(downNum * 1.33))),
          tenureMonths,
        },
        {
          label: 'Extended Tenure (+24m)',
          downPayment: baseInput.downPayment,
          tenureMonths: Math.min(360, tenureMonths + 24),
        },
      ];

      const res = await fetch('/api/v1/intelligence/purchases/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseInput, variants }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || json.error || 'Purchase simulation failed');
      }
      setPurchaseComparison(json.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Purchase analysis failed');
    } finally {
      setSimulatingPurchase(false);
    }
  };

  const handleSavePurchaseScenario = async () => {
    setSavingScenario(true);
    setError(null);
    try {
      const res = await fetch('/api/v1/intelligence/purchases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: scenarioName.trim() || `${purchaseCategory} Scenario`,
          inputAssumptions: buildPurchaseInputPayload(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || json.error || 'Failed to save scenario');
      }
      await loadIntelligenceData(lookbackMonths);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save scenario');
    } finally {
      setSavingScenario(false);
    }
  };

  const handleDeleteSavedScenario = async (id: string) => {
    setError(null);
    try {
      const res = await fetch(`/api/v1/intelligence/purchases/${id}`, { method: 'DELETE' });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || json.error || 'Failed to delete scenario');
      }
      setSavedScenarios((prev) => prev.filter((s) => s.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const handleRunDebtSim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLoanId) return;
    setError(null);
    try {
      const res = await fetch('/api/v1/planning/debt-simulation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          loanId: selectedLoanId,
          extraMonthlyPrincipal: extraMonthlyPrincipal.trim() || '0',
          oneTimePrepayment: oneTimePrepayment.trim() || '0',
          strategy: debtStrategy,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || json.error || 'Debt simulation failed');
      }
      setDebtSimResult(json.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Debt simulation failed');
    }
  };

  const handleRunRetirementPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await fetch('/api/v1/planning/retirement', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentAge: retCurrentAge,
          retirementAge: retAge,
          lifeExpectancy: retLifespan,
          currentRetirementAssets: retAssets.trim() || '0',
          currentMonthlyExpenses: retMonthlyExp.trim(),
          expectedInflationRate: retInflation.trim() || '6',
          preRetirementReturnRate: retPreReturn.trim() || '10',
          postRetirementReturnRate: retPostReturn.trim() || '7',
          existingMonthlyContribution: retContrib.trim() || '0',
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || json.error || 'Retirement calculation failed');
      }
      setRetPlanResult(json.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Retirement calculation failed');
    }
  };

  const currency =
    healthReport?.currency ?? dashSnapshot?.financialSummary?.currency ?? Currency.INR;

  const dimensionChartData =
    healthReport?.dimensions
      .filter((d) => d.hasSufficientData && d.score !== null)
      .map((d) => ({
        label: d.label,
        pct: Math.round(((d.score ?? 0) / d.maxScore) * 100),
        explanation: d.explanation,
      })) ?? [];

  const retirementChartData =
    retPlanResult?.yearlyTrajectory.map((pt) => ({
      age: pt.age,
      Nominal: Number(pt.nominalBalance),
      Real: Number(pt.realBalance),
      currency: retPlanResult.currency,
    })) ?? [];

  return (
    <div className="px-3.5 py-4 sm:p-6 lg:p-8 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] md:pb-8 max-w-7xl mx-auto w-full min-w-0 space-y-6 sm:space-y-8">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3.5">
        <div>
          <div className="flex items-center gap-2.5">
            <BrainCircuit className="w-5 h-5 sm:w-6 sm:h-6 text-blue-600 dark:text-cyan-400 shrink-0" />
            <h1 className="text-lg sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Financial Decision Intelligence
            </h1>
          </div>
          <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            Deterministic affordability planner, multi-dimension health report, and interactive financial calculators grounded in your live ledger.
          </p>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          <div className="w-44 sm:w-48">
            <CustomSelect
              size="sm"
              aria-label="Lookback baseline months"
              value={lookbackMonths}
              onChange={(e) => setLookbackMonths(Number(e.target.value))}
            >
              <option value={3}>3-Month Baseline</option>
              <option value={6}>6-Month Baseline</option>
              <option value={12}>12-Month Baseline</option>
            </CustomSelect>
          </div>

          <button
            type="button"
            onClick={() => void loadIntelligenceData(lookbackMonths)}
            className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-2.5 border-b border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setActiveTab('overview')}
          className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
            activeTab === 'overview'
              ? 'bg-blue-600 text-white border border-blue-600 dark:bg-blue-500/20 dark:text-blue-300 dark:border-blue-500/40 shadow-xs'
              : 'bg-white dark:bg-[#111827] text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-800 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <ShieldCheck className="w-4 h-4 shrink-0" />
          Health &amp; Opportunities
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('purchases')}
          className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
            activeTab === 'purchases'
              ? 'bg-blue-600 text-white border border-blue-600 dark:bg-blue-600 dark:text-white dark:border-blue-500 shadow-xs'
              : 'bg-white dark:bg-[#111827] text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-800 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Car className="w-4 h-4 shrink-0" />
          Major Purchase Planner
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('calculators')}
          className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
            activeTab === 'calculators'
              ? 'bg-blue-600 text-white border border-blue-600 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500/40 shadow-xs'
              : 'bg-white dark:bg-[#111827] text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-800 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Calculator className="w-4 h-4 shrink-0" />
          Interactive Calculators
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 flex items-center gap-3 text-sm text-rose-700 dark:text-rose-300">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* TAB 1: FINANCIAL OVERVIEW, HEALTH SCORE & WEALTH OPPORTUNITIES */}
      {activeTab === 'overview' && (
        <div className="space-y-5 sm:space-y-7">
          {/* Top Overview Strip */}
          {loading && !healthReport ? (
            <div className="grid grid-cols-2 lg:grid-cols-6 gap-2.5 sm:gap-4">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <div key={i} className="h-24 rounded-2xl bg-slate-200/70 dark:bg-slate-900/60 animate-pulse" />
              ))}
            </div>
          ) : (
            healthReport && (
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-4 text-xs">
                <div className="p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-xs">
                  <span className="text-slate-500 dark:text-slate-400">Net Worth</span>
                  <p className="mt-1 text-base sm:text-lg font-bold font-mono text-slate-900 dark:text-white truncate">
                    {MoneyUtil.format(
                      dashSnapshot?.netWorthSummary?.netWorth ?? '0.00',
                      currency
                    )}
                  </p>
                </div>
                <div className="p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-xs">
                  <span className="text-slate-500 dark:text-slate-400">Net Liquid Position</span>
                  <p className="mt-1 text-base sm:text-lg font-bold font-mono text-blue-700 dark:text-cyan-300 truncate">
                    {MoneyUtil.format(healthReport.liquidityHealth.netLiquidPosition, currency)}
                  </p>
                </div>
                <div className="p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-xs">
                  <span className="text-slate-500 dark:text-slate-400">Monthly Savings Cap.</span>
                  <p className="mt-1 text-base sm:text-lg font-bold font-mono text-emerald-700 dark:text-emerald-400 truncate">
                    {MoneyUtil.format(
                      savingsCapacity?.estimatedMonthlySavingsCapacity ?? '0.00',
                      currency
                    )}
                  </p>
                </div>
                <div className="p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-xs">
                  <span className="text-slate-500 dark:text-slate-400">Monthly Debt EMIs</span>
                  <p className="mt-1 text-base sm:text-lg font-bold font-mono text-rose-700 dark:text-rose-300 truncate">
                    {MoneyUtil.format(healthReport.debtHealth.monthlyEmiCommitments, currency)}
                  </p>
                </div>
                <div className="p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-xs">
                  <span className="text-slate-500 dark:text-slate-400">Emergency Coverage</span>
                  <p className="mt-1 text-base sm:text-lg font-bold font-mono text-slate-900 dark:text-white">
                    {healthReport.liquidityHealth.emergencyFundCoverageMonths} mo
                  </p>
                </div>
                <div className="p-3.5 sm:p-4 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-xs">
                  <span className="text-slate-500 dark:text-slate-400">Active Goals</span>
                  <p className="mt-1 text-base sm:text-lg font-bold font-mono text-slate-900 dark:text-white">
                    {healthReport.goalHealth.activeGoals}{' '}
                    <span className="text-[11px] font-normal text-emerald-700 dark:text-emerald-400">
                      ({healthReport.goalHealth.onTrackGoals} on track)
                    </span>
                  </p>
                </div>
              </div>
            )
          )}

          {/* Financial Health Score & Dimension Chart */}
          {healthReport && (
            <section className="p-4 sm:p-6 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-4">
                <div>
                  <h2 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-white">
                    Financial Health Score
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Data Coverage: {healthReport.dataCoveragePercentage}% · Confidence:{' '}
                    <span className="font-semibold text-blue-700 dark:text-cyan-300">
                      {healthReport.confidence}
                    </span>
                  </p>
                </div>
                <div className="flex items-baseline gap-1.5">
                  <span
                    className={`text-3xl sm:text-4xl font-extrabold font-mono ${
                      healthReport.overallScore >= 60
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : healthReport.overallScore > 0
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {healthReport.overallScore}
                  </span>
                  <span className="text-sm text-slate-500 dark:text-slate-400">/ 100</span>
                </div>
              </div>

              <div
                className={`grid grid-cols-1 ${
                  isMounted && dimensionChartData.length > 0 ? 'lg:grid-cols-2 gap-5' : 'gap-3'
                }`}
              >
                {isMounted && dimensionChartData.length > 0 && (
                  <div className="h-56 sm:h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={dimensionChartData}
                        layout="vertical"
                        margin={{ top: 5, right: 16, left: 10, bottom: 5 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                        <XAxis type="number" domain={[0, 100]} stroke="#64748B" fontSize={11} />
                        <YAxis
                          type="category"
                          dataKey="label"
                          width={130}
                          stroke="#94A3B8"
                          fontSize={11}
                        />
                        <Tooltip content={<HealthBarTooltip />} />
                        <Bar dataKey="pct" fill="#2563EB" radius={[0, 6, 6, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}

                <div className="space-y-2.5 text-xs">
                  {healthReport.dimensions.map((d) => {
                    const isExpanded = Boolean(expandedDimensions[d.key]);
                    return (
                      <div
                        key={d.key}
                        className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 dark:text-white">{d.label}</p>
                            <p className="text-slate-600 dark:text-slate-400 mt-0.5">{d.explanation}</p>
                          </div>
                          <span
                            className={`font-mono font-bold shrink-0 ${
                              d.hasSufficientData && d.score !== null
                                ? 'text-blue-700 dark:text-cyan-300'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {d.hasSufficientData && d.score !== null
                              ? `${d.score}/${d.maxScore}`
                              : 'N/A'}
                          </span>
                        </div>

                        <div className="pt-0.5">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedDimensions((prev) => ({
                                ...prev,
                                [d.key]: !prev[d.key],
                              }))
                            }
                            className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                          >
                            {isExpanded ? 'Hide formula details' : 'Formula & weight'}
                          </button>
                          {isExpanded && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                              Weight: {d.weight}% · Confidence: {d.confidence} · Formula: {d.formula}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800/80 flex items-start gap-2 text-xs text-slate-600 dark:text-slate-400">
                <Info className="w-4 h-4 text-blue-600 dark:text-cyan-400 shrink-0 mt-0.5" />
                <span>{healthReport.disclaimer}</span>
              </div>
            </section>
          )}

          {/* Wealth Opportunities */}
          {opportunitiesReport && (
            <section className="space-y-4">
              <div className="flex items-center gap-2">
                <Lightbulb className="w-5 h-5 text-amber-500 dark:text-amber-400" />
                <h2 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-white">
                  Wealth Improvement Opportunities
                </h2>
              </div>

              {opportunitiesReport.opportunities.length === 0 ? (
                <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 shadow-xs">
                  No urgent improvement triggers detected for this reporting period.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {opportunitiesReport.opportunities.map((opp) => (
                    <div
                      key={opp.id}
                      className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-xs space-y-3 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                          {opp.title}
                        </h3>
                        <span
                          className={`px-2 py-0.5 rounded-full border text-[11px] font-semibold shrink-0 ${getPriorityBadge(
                            opp.priority
                          )}`}
                        >
                          {opp.priority}
                        </span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-300">{opp.description}</p>
                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800/80 space-y-1">
                        <p className="text-slate-600 dark:text-slate-400">
                          <span className="text-slate-900 dark:text-slate-200 font-semibold">
                            Evidence:
                          </span>{' '}
                          {opp.supportingEvidence}
                        </p>
                        <p className="text-slate-600 dark:text-slate-400">
                          <span className="text-slate-900 dark:text-slate-200 font-semibold">
                            Rule:
                          </span>{' '}
                          {opp.ruleOrCalculation}
                        </p>
                        <p className="text-slate-600 dark:text-slate-400">
                          <span className="text-slate-900 dark:text-slate-200 font-semibold">
                            Action:
                          </span>{' '}
                          {opp.requiredAction}
                        </p>
                        <p className="text-slate-500 dark:text-slate-500">
                          <span className="text-slate-700 dark:text-slate-300 font-semibold">
                            Trade-offs:
                          </span>{' '}
                          {opp.risksAndTradeoffs}
                        </p>
                      </div>
                      {Number(opp.estimatedMonthlyImpact) > 0 && (
                        <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-400 font-mono font-semibold">
                          <span>
                            Est. Monthly Impact:{' '}
                            {MoneyUtil.format(opp.estimatedMonthlyImpact, currency)}
                          </span>
                          <span>
                            Annual: {MoneyUtil.format(opp.estimatedAnnualImpact, currency)}
                          </span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* TAB 2: MAJOR PURCHASE AFFORDABILITY PLANNER */}
      {activeTab === 'purchases' && (
        <div className="space-y-8">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <form
              onSubmit={handleAnalyzePurchase}
              className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-xs space-y-4 text-xs"
            >
                                                                                                                  <h2 className="text-base font-bold text-white">Configure Major Purchase</h2>

                                                                                                                  <div className="grid grid-cols-3 gap-2">
                                                                                                                    {[
                                                                                                                      { cat: PurchaseCategory.CAR, label: 'Car', Icon: Car },
                                                                                                                      { cat: PurchaseCategory.HOME, label: 'Home', Icon: Home },
                                                                                                                      { cat: PurchaseCategory.OTHER, label: 'Other', Icon: Package },
                                                                                                                    ].map(({ cat, label, Icon }) => (
                                                                                                                      <button
                                                                                                                        key={cat}
                                                                                                                        type="button"
                                                                                                                        onClick={() => setPurchaseCategory(cat)}
                                                                                                                        className={`flex items-center justify-center gap-1.5 py-2 rounded-xl border font-semibold ${purchaseCategory === cat
                                                                                                                          ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-300'
                                                                                                                          : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-400'
                                                                                                                          }`}
                                                                                                                      >
                                                                                                                        <Icon className="w-3.5 h-3.5" />
                                                                                                                        {label}
                                                                                                                      </button>
                                                                                                                    ))}
                                                                                                                  </div>

                                                                                                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                                                                                                    <div className="sm:col-span-2">
                                                                                                                      <label className="block text-slate-300 mb-1">Scenario Name</label>
                                                                                                                      <input
                                                                                                                        type="text"
                                                                                                                        value={scenarioName}
                                                                                                                        onChange={(e) => setScenarioName(e.target.value)}
                                                                                                                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
                                                                                                                      />
                                                                                                                    </div>
                                                                                                                    <div>
                                                                                                                      <label className="block text-slate-300 mb-1">Purchase Price</label>
                                                                                                                      <input
                                                                                                                        required
                                                                                                                        type="text"
                                                                                                                        value={purchasePrice}
                                                                                                                        onChange={(e) => setPurchasePrice(e.target.value)}
                                                                                                                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono"
                                                                                                                      />
                                                                                                                    </div>
                                                                                                                    <div>
                                                                                                                      <label className="block text-slate-300 mb-1">Down Payment</label>
                                                                                                                      <input
                                                                                                                        type="text"
                                                                                                                        value={downPayment}
                                                                                                                        onChange={(e) => setDownPayment(e.target.value)}
                                                                                                                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono"
                                                                                                                      />
                                                                                                                    </div>
                                                                                                                    <div>
                                                                                                                      <label className="block text-slate-300 mb-1">Interest Rate (% p.a.)</label>
                                                                                                                      <input
                                                                                                                        type="text"
                                                                                                                        value={annualInterestRate}
                                                                                                                        onChange={(e) => setAnnualInterestRate(e.target.value)}
                                                                                                                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono"
                                                                                                                      />
                                                                                                                    </div>
                                                                                                                    <div>
                                                                                                                      <label className="block text-slate-300 mb-1">Tenure (Months)</label>
                                                                                                                      <input
                                                                                                                        type="number"
                                                                                                                        min={1}
                                                                                                                        max={480}
                                                                                                                        value={tenureMonths}
                                                                                                                        onChange={(e) => setTenureMonths(Number(e.target.value) || 60)}
                                                                                                                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono"
                                                                                                                      />
                                                                                                                    </div>

                                                                                                                    <div>
                                                                                                                      <label className="block text-slate-400 mb-1">
                                                                                                                        {purchaseCategory === PurchaseCategory.HOME
                                                                                                                          ? 'Registration & Stamp Duty'
                                                                                                                          : 'Registration / RTO'}
                                                                                                                      </label>
                                                                                                                      <input
                                                                                                                        type="text"
                                                                                                                        value={regOrStampDuty}
                                                                                                                        onChange={(e) => setRegOrStampDuty(e.target.value)}
                                                                                                                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono"
                                                                                                                      />
                                                                                                                    </div>
                                                                                                                    <div>
                                                                                                                      <label className="block text-slate-400 mb-1">Processing Fees</label>
                                                                                                                      <input
                                                                                                                        type="text"
                                                                                                                        value={processingFees}
                                                                                                                        onChange={(e) => setProcessingFees(e.target.value)}
                                                                                                                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono"
                                                                                                                      />
                                                                                                                    </div>
                                                                                                                    <div>
                                                                                                                      <label className="block text-slate-400 mb-1">
                                                                                                                        {purchaseCategory === PurchaseCategory.CAR
                                                                                                                          ? 'Monthly Fuel'
                                                                                                                          : 'Monthly Utilities'}
                                                                                                                      </label>
                                                                                                                      <input
                                                                                                                        type="text"
                                                                                                                        value={fuelOrUtilities}
                                                                                                                        onChange={(e) => setFuelOrUtilities(e.target.value)}
                                                                                                                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono"
                                                                                                                      />
                                                                                                                    </div>
                                                                                                                    <div>
                                                                                                                      <label className="block text-slate-400 mb-1">Monthly Insurance</label>
                                                                                                                      <input
                                                                                                                        type="text"
                                                                                                                        value={insuranceCost}
                                                                                                                        onChange={(e) => setInsuranceCost(e.target.value)}
                                                                                                                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono"
                                                                                                                      />
                                                                                                                    </div>
                                                                                                                    <div>
                                                                                                                      <label className="block text-slate-400 mb-1">Monthly Maintenance</label>
                                                                                                                      <input
                                                                                                                        type="text"
                                                                                                                        value={maintenanceCost}
                                                                                                                        onChange={(e) => setMaintenanceCost(e.target.value)}
                                                                                                                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono"
                                                                                                                      />
                                                                                                                    </div>
                                                                                                                    <div>
                                                                                                                      <label className="block text-slate-400 mb-1">
                                                                                                                        {purchaseCategory === PurchaseCategory.HOME
                                                                                                                          ? 'Monthly Property Tax'
                                                                                                                          : 'Monthly Parking'}
                                                                                                                      </label>
                                                                                                                      <input
                                                                                                                        type="text"
                                                                                                                        value={parkingOrTax}
                                                                                                                        onChange={(e) => setParkingOrTax(e.target.value)}
                                                                                                                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono"
                                                                                                                      />
                                                                                                                    </div>
                                                                                                                  </div>

                                                                                                                  <div className="flex gap-2 pt-2">
                                                                                                                    <button
                                                                                                                      type="submit"
                                                                                                                      disabled={simulatingPurchase}
                                                                                                                      className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 text-slate-950 font-bold disabled:opacity-50"
                                                                                                                    >
                                                                                                                      {simulatingPurchase ? 'Analyzing...' : 'Analyze & Compare'}
                                                                                                                    </button>
                                                                                                                    <button
                                                                                                                      type="button"
                                                                                                                      disabled={savingScenario}
                                                                                                                      onClick={() => void handleSavePurchaseScenario()}
                                                                                                                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-800 text-white hover:bg-slate-700 font-semibold disabled:opacity-50"
                                                                                                                    >
                                                                                                                      <Save className="w-3.5 h-3.5" />
                                                                                                                      Save
                                                                                                                    </button>
                                                                                                                  </div>
                                                                                                                </form>

                                                                                                                {/* Results & Side-by-Side Comparison */}
                                                                                                                <div className="lg:col-span-2 space-y-6">
                                                                                                                  {purchaseComparison ? (
                                                                                                                    <>
                                                                                                                      <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-800 space-y-4">
                                                                                                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                                                                                                          <div>
                                                                                                                            <h3 className="text-base font-bold text-white">
                                                                                                                              {purchaseComparison.baseline.scenarioLabel}
                                                                                                                            </h3>
                                                                                                                            <p className="text-xs text-slate-400">
                                                                                                                              Loan: {MoneyUtil.format(purchaseComparison.baseline.amortization.loanAmount, currency)} · EMI:{' '}
                                                                                                                              {MoneyUtil.format(purchaseComparison.baseline.amortization.proposedEmi, currency)}/mo
                                                                                                                            </p>
                                                                                                                          </div>
                                                                                                                          <span
                                                                                                                            className={`px-3 py-1 rounded-full border text-xs font-bold ${getClassificationBadge(purchaseComparison.baseline.classification).className
                                                                                                                              }`}
                                                                                                                          >
                                                                                                                            {getClassificationBadge(purchaseComparison.baseline.classification).label}
                                                                                                                          </span>
                                                                                                                        </div>

                                                                                                                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                                                                                                                          <div>
                                                                                                                            <span className="text-slate-400">Post-Purchase Surplus</span>
                                                                                                                            <p className="font-mono font-bold text-white mt-0.5">
                                                                                                                              {MoneyUtil.format(
                                                                                                                                purchaseComparison.baseline.projectedMonthlySurplusAfterPurchase,
                                                                                                                                currency
                                                                                                                              )}
                                                                                                                            </p>
                                                                                                                          </div>
                                                                                                                          <div>
                                                                                                                            <span className="text-slate-400">Post-Purchase DTI</span>
                                                                                                                            <p className="font-mono font-bold text-cyan-300 mt-0.5">
                                                                                                                              {purchaseComparison.baseline.debtToIncomeRatioPercentage}%
                                                                                                                            </p>
                                                                                                                          </div>
                                                                                                                          <div>
                                                                                                                            <span className="text-slate-400">Remaining Liquid</span>
                                                                                                                            <p className="font-mono font-bold text-emerald-400 mt-0.5">
                                                                                                                              {MoneyUtil.format(
                                                                                                                                purchaseComparison.baseline.remainingLiquidAssetsAfterPurchase,
                                                                                                                                currency
                                                                                                                              )}
                                                                                                                            </p>
                                                                                                                          </div>
                                                                                                                          <div>
                                                                                                                            <span className="text-slate-400">Emergency Coverage</span>
                                                                                                                            <p className="font-mono font-bold text-white mt-0.5">
                                                                                                                              {purchaseComparison.baseline.postPurchaseEmergencyFundMonths} mo
                                                                                                                            </p>
                                                                                                                          </div>
                                                                                                                        </div>

                                                                                                                        <ul className="space-y-1 text-xs text-slate-300 list-disc list-inside">
                                                                                                                          {purchaseComparison.baseline.classificationReasons.map((r, i) => (
                                                                                                                            <li key={i}>{r}</li>
                                                                                                                          ))}
                                                                                                                        </ul>

                                                                                                                        <details className="rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-800/80 p-3 text-xs text-slate-300">
                                                                                                                          <summary className="cursor-pointer font-semibold text-cyan-300">
                                                                                                                            View Calculation Inputs, Actual Records &amp; Estimates
                                                                                                                          </summary>
                                                                                                                          <div className="mt-2.5 grid grid-cols-1 md:grid-cols-3 gap-3 text-[11px]">
                                                                                                                            <div>
                                                                                                                              <p className="font-semibold text-emerald-300 mb-1">Actual Financial Records</p>
                                                                                                                              <ul className="list-disc list-inside space-y-0.5 text-slate-400">
                                                                                                                                {purchaseComparison.baseline.dataSources.actuals.map((item, idx) => (
                                                                                                                                  <li key={idx}>{item}</li>
                                                                                                                                ))}
                                                                                                                              </ul>
                                                                                                                            </div>
                                                                                                                            <div>
                                                                                                                              <p className="font-semibold text-cyan-300 mb-1">User Assumptions</p>
                                                                                                                              <ul className="list-disc list-inside space-y-0.5 text-slate-400">
                                                                                                                                {purchaseComparison.baseline.dataSources.userAssumptions.map((item, idx) => (
                                                                                                                                  <li key={idx}>{item}</li>
                                                                                                                                ))}
                                                                                                                              </ul>
                                                                                                                            </div>
                                                                                                                            <div>
                                                                                                                              <p className="font-semibold text-amber-300 mb-1">Estimates</p>
                                                                                                                              <ul className="list-disc list-inside space-y-0.5 text-slate-400">
                                                                                                                                {purchaseComparison.baseline.dataSources.estimates.map((item, idx) => (
                                                                                                                                  <li key={idx}>{item}</li>
                                                                                                                                ))}
                                                                                                                              </ul>
                                                                                                                            </div>
                                                                                                                          </div>
                                                                                                                        </details>

                                                                                                                        {purchaseComparison.baseline.buyNowVsSaveLater && (
                                                                                                                          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-800 text-xs text-slate-300">
                                                                                                                            <span className="font-semibold text-cyan-300">Buy Now vs. Save First:</span>{' '}
                                                                                                                            Waiting to add{' '}
                                                                                                                            <span className="font-mono text-white">
                                                                                                                              {MoneyUtil.format(
                                                                                                                                purchaseComparison.baseline.buyNowVsSaveLater
                                                                                                                                  .projectedAdditionalDownPayment,
                                                                                                                                currency
                                                                                                                              )}
                                                                                                                            </span>{' '}
                                                                                                                            in down payment reduces EMI to{' '}
                                                                                                                            <span className="font-mono text-emerald-400">
                                                                                                                              {MoneyUtil.format(
                                                                                                                                purchaseComparison.baseline.buyNowVsSaveLater.saveLaterEmi,
                                                                                                                                currency
                                                                                                                              )}
                                                                                                                            </span>{' '}
                                                                                                                            and saves ~{' '}
                                                                                                                            <span className="font-mono text-emerald-400">
                                                                                                                              {MoneyUtil.format(
                                                                                                                                purchaseComparison.baseline.buyNowVsSaveLater
                                                                                                                                  .estimatedInterestSavedByWaiting,
                                                                                                                                currency
                                                                                                                              )}
                                                                                                                            </span>{' '}
                                                                                                                            in interest.
                                                                                                                          </div>
                                                                                                                        )}
                                                                                                                      </div>

                                                                                                                      {/* Side-by-Side Variant Table / Mobile Cards */}
                                                                                                                      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-800 space-y-3">
                                                                                                                        <h3 className="text-sm font-bold text-white">Scenario Comparison</h3>
                                                                                                                        <div className="md:hidden space-y-2.5">
                                                                                                                          {purchaseComparison.scenarios.map((sc) => (
                                                                                                                            <div
                                                                                                                              key={sc.scenarioLabel}
                                                                                                                              className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-800 space-y-2 text-xs"
                                                                                                                            >
                                                                                                                              <div className="flex items-center justify-between gap-2">
                                                                                                                                <span className="font-semibold text-white">{sc.scenarioLabel}</span>
                                                                                                                                <span
                                                                                                                                  className={`px-2 py-0.5 rounded-full border text-[11px] font-semibold ${getClassificationBadge(sc.classification).className
                                                                                                                                    }`}
                                                                                                                                >
                                                                                                                                  {getClassificationBadge(sc.classification).label}
                                                                                                                                </span>
                                                                                                                              </div>
                                                                                                                              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800/70">
                                                                                                                                <div>
                                                                                                                                  <span className="block text-[10px] text-slate-400">EMI</span>
                                                                                                                                  <span className="font-mono font-semibold text-white">
                                                                                                                                    {MoneyUtil.format(sc.amortization.proposedEmi, currency)}
                                                                                                                                  </span>
                                                                                                                                </div>
                                                                                                                                <div className="text-right">
                                                                                                                                  <span className="block text-[10px] text-slate-400">Total Interest</span>
                                                                                                                                  <span className="font-mono text-slate-200">
                                                                                                                                    {MoneyUtil.format(sc.amortization.totalInterestPayable, currency)}
                                                                                                                                  </span>
                                                                                                                                </div>
                                                                                                                                <div>
                                                                                                                                  <span className="block text-[10px] text-slate-400">Surplus After</span>
                                                                                                                                  <span className="font-mono text-slate-200">
                                                                                                                                    {MoneyUtil.format(sc.projectedMonthlySurplusAfterPurchase, currency)}
                                                                                                                                  </span>
                                                                                                                                </div>
                                                                                                                                <div className="text-right">
                                                                                                                                  <span className="block text-[10px] text-slate-400">Emergency</span>
                                                                                                                                  <span className="font-mono text-slate-200">
                                                                                                                                    {sc.postPurchaseEmergencyFundMonths}m
                                                                                                                                  </span>
                                                                                                                                </div>
                                                                                                                              </div>
                                                                                                                            </div>
                                                                                                                          ))}
                                                                                                                        </div>
                                                                                                                        <div className="hidden md:block overflow-x-auto">
                                                                                                                          <table className="w-full text-left text-xs">
                                                                                                                            <thead className="text-slate-400 border-b border-slate-800">
                                                                                                                              <tr>
                                                                                                                                <th className="py-2 pr-3">Scenario</th>
                                                                                                                                <th className="py-2 pr-3">EMI</th>
                                                                                                                                <th className="py-2 pr-3">Total Interest</th>
                                                                                                                                <th className="py-2 pr-3">Surplus After</th>
                                                                                                                                <th className="py-2 pr-3">Emergency</th>
                                                                                                                                <th className="py-2">Assessment</th>
                                                                                                                              </tr>
                                                                                                                            </thead>
                                                                                                                            <tbody className="divide-y divide-slate-800/70">
                                                                                                                              {purchaseComparison.scenarios.map((sc) => (
                                                                                                                                <tr key={sc.scenarioLabel} className="text-slate-200">
                                                                                                                                  <td className="py-2.5 pr-3 font-semibold">{sc.scenarioLabel}</td>
                                                                                                                                  <td className="py-2.5 pr-3 font-mono">
                                                                                                                                    {MoneyUtil.format(sc.amortization.proposedEmi, currency)}
                                                                                                                                  </td>
                                                                                                                                  <td className="py-2.5 pr-3 font-mono">
                                                                                                                                    {MoneyUtil.format(sc.amortization.totalInterestPayable, currency)}
                                                                                                                                  </td>
                                                                                                                                  <td className="py-2.5 pr-3 font-mono">
                                                                                                                                    {MoneyUtil.format(sc.projectedMonthlySurplusAfterPurchase, currency)}
                                                                                                                                  </td>
                                                                                                                                  <td className="py-2.5 pr-3 font-mono">
                                                                                                                                    {sc.postPurchaseEmergencyFundMonths}m
                                                                                                                                  </td>
                                                                                                                                  <td className="py-2.5">
                                                                                                                                    <span
                                                                                                                                      className={`px-2 py-0.5 rounded-full border text-[11px] font-semibold ${getClassificationBadge(sc.classification).className
                                                                                                                                        }`}
                                                                                                                                    >
                                                                                                                                      {getClassificationBadge(sc.classification).label}
                                                                                                                                    </span>
                                                                                                                                  </td>
                                                                                                                                </tr>
                                                                                                                              ))}
                                                                                                                            </tbody>
                                                                                                                          </table>
                                                                                                                        </div>
                                                                                                                      </div>
                                                                                                                    </>
                                                                                                                  ) : (
                                                                                                                    <div className="p-8 rounded-2xl bg-white dark:bg-[#111827] border border-dashed border-slate-200 dark:border-slate-800 text-center text-xs text-slate-400">
                                                                                                                      Enter your target purchase price, down payment, financing terms, and ownership expenses to run a read-only affordability &amp; multi-scenario comparison.
                                                                                                                    </div>
                                                                                                                  )}

                                                                                                                  {/* Saved Purchase Scenarios */}
                                                                                                                  <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-800 space-y-3">
                                                                                                                    <h3 className="text-sm font-bold text-white">Saved Purchase Scenarios</h3>
                                                                                                                    {savedScenarios.length === 0 ? (
                                                                                                                      <p className="text-xs text-slate-400">No saved purchase scenarios yet.</p>
                                                                                                                    ) : (
                                                                                                                      <div className="space-y-2.5">
                                                                                                                        {savedScenarios.map((sc) => (
                                                                                                                          <div
                                                                                                                            key={sc.id}
                                                                                                                            className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs"
                                                                                                                          >
                                                                                                                            <div>
                                                                                                                              <div className="flex items-center gap-2">
                                                                                                                                <span className="font-semibold text-white">{sc.name}</span>
                                                                                                                                <span
                                                                                                                                  className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${getClassificationBadge(sc.snapshotResult.classification).className
                                                                                                                                    }`}
                                                                                                                                >
                                                                                                                                  {getClassificationBadge(sc.snapshotResult.classification).label}
                                                                                                                                </span>
                                                                                                                                {sc.isStale && (
                                                                                                                                  <span
                                                                                                                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px]"
                                                                                                                                    title={sc.staleReasons.join(' ')}
                                                                                                                                  >
                                                                                                                                    <AlertTriangle className="w-3 h-3" />
                                                                                                                                    Financials Changed
                                                                                                                                  </span>
                                                                                                                                )}
                                                                                                                              </div>
                                                                                                                              <p className="text-slate-400 mt-0.5">
                                                                                                                                Price:{' '}
                                                                                                                                {MoneyUtil.format(sc.inputAssumptions.purchasePrice, sc.currency)} ·
                                                                                                                                EMI:{' '}
                                                                                                                                {MoneyUtil.format(
                                                                                                                                  sc.snapshotResult.amortization.proposedEmi,
                                                                                                                                  sc.currency
                                                                                                                                )}
                                                                                                                              </p>
                                                                                                                            </div>

                                                                                                                            <button
                                                                                                                              type="button"
                                                                                                                              onClick={() => void handleDeleteSavedScenario(sc.id)}
                                                                                                                              className="p-1.5 rounded-lg bg-slate-800 text-slate-400 hover:text-rose-300"
                                                                                                                              title="Delete saved scenario"
                                                                                                                            >
                                                                                                                              <Trash2 className="w-3.5 h-3.5" />
                                                                                                                            </button>
                                                                                                                          </div>
                                                                                                                        ))}
                                                                                                                      </div>
                                                                                                                    )}
                                                                                                                  </div>
                                                                                                                </div>
                                                                                                              </div>
                                                                                                            </div>
                                                                                                          )}

                                                                                                          {/* TAB 3: INTERACTIVE PLANNING CALCULATORS */}
                                                                                                          {activeTab === 'calculators' && (
                                                                                                            <div className="space-y-8">
                                                                                                              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                                                                                                                {/* Savings Capacity */}
                                                                                                                {savingsCapacity && (
                                                                                                                  <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-800 space-y-4 text-xs">
                                                                                                                    <div className="flex items-center justify-between">
                                                                                                                      <h2 className="text-base font-bold text-white">Savings Capacity Breakdown</h2>
                                                                                                                      <span className="text-[11px] text-slate-400">
                                                                                                                        {savingsCapacity.lookbackMonths}m window
                                                                                                                      </span>
                                                                                                                    </div>
                                                                                                                    <div className="grid grid-cols-2 gap-3">
                                                                                                                      <div>
                                                                                                                        <span className="text-slate-400">Avg. Monthly Income</span>
                                                                                                                        <p className="font-mono font-bold text-white">
                                                                                                                          {MoneyUtil.format(savingsCapacity.averageMonthlyIncome, currency)}
                                                                                                                        </p>
                                                                                                                      </div>
                                                                                                                      <div>
                                                                                                                        <span className="text-slate-400">Avg. Monthly Expenses</span>
                                                                                                                        <p className="font-mono font-bold text-white">
                                                                                                                          {MoneyUtil.format(savingsCapacity.averageMonthlyExpenses, currency)}
                                                                                                                        </p>
                                                                                                                      </div>
                                                                                                                      <div>
                                                                                                                        <span className="text-slate-400">Debt EMIs / Mo</span>
                                                                                                                        <p className="font-mono font-bold text-rose-300">
                                                                                                                          {MoneyUtil.format(savingsCapacity.monthlyDebtCommitments, currency)}
                                                                                                                        </p>
                                                                                                                      </div>
                                                                                                                      <div>
                                                                                                                        <span className="text-slate-400">Investments / Mo</span>
                                                                                                                        <p className="font-mono font-bold text-cyan-300">
                                                                                                                          {MoneyUtil.format(
                                                                                                                            savingsCapacity.averageMonthlyInvestmentContributions,
                                                                                                                            currency
                                                                                                                          )}
                                                                                                                        </p>
                                                                                                                      </div>
                                                                                                                      <div>
                                                                                                                        <span className="text-slate-400">Est. Savings Capacity</span>
                                                                                                                        <p className="font-mono font-bold text-emerald-400">
                                                                                                                          {MoneyUtil.format(
                                                                                                                            savingsCapacity.estimatedMonthlySavingsCapacity,
                                                                                                                            currency
                                                                                                                          )}
                                                                                                                        </p>
                                                                                                                      </div>
                                                                                                                      <div>
                                                                                                                        <span className="text-slate-400">Recommended Max Goal</span>
                                                                                                                        <p className="font-mono font-bold text-emerald-300">
                                                                                                                          {MoneyUtil.format(savingsCapacity.recommendedMaxGoalContribution, currency)}
                                                                                                                        </p>
                                                                                                                      </div>
                                                                                                                    </div>
                                                                                                                    <p className="text-[11px] text-slate-400">{savingsCapacity.disclaimer}</p>
                                                                                                                  </div>
                                                                                                                )}

                                                                                                                {/* Debt Payoff Simulator */}
                                                                                                                <div className="p-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-800 space-y-4 text-xs">
                                                                                                                  <h2 className="text-base font-bold text-white">Read-Only Debt Payoff Simulator</h2>
                                                                                                                  {loans.length === 0 ? (
                                                                                                                    <p className="text-slate-400">
                                                                                                                      No active loans found. Add a loan in the Loans module to simulate prepayments.
                                                                                                                    </p>
                                                                                                                  ) : (
                                                                                                                    <form onSubmit={handleRunDebtSim} className="space-y-3">
                                                                                                                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                                                                                                        <div>
                                                                                                                          <label className="block text-slate-300 mb-1">Loan</label>
                                                                                                                          <CustomSelect
                                                                                                                            value={selectedLoanId}
                                                                                                                            onChange={(e) => setSelectedLoanId(e.target.value)}
                                                                                                                            className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
                                                                                                                          >
                                                                                                                            {loans.map((l) => (
                                                                                                                              <option key={l.id} value={l.id}>
                                                                                                                                {l.name} ({MoneyUtil.format(l.outstandingPrincipal, l.currency)})
                                                                                                                              </option>
                                                                                                                            ))}
                                                                                                                          </CustomSelect>
                                                                                                                        </div>
                                                                                                                        <div>
                                                                                                                          <label className="block text-slate-300 mb-1">Strategy</label>
                                                                                                                          <CustomSelect
                                                                                                                            value={debtStrategy}
                                                                                                                            onChange={(e) => setDebtStrategy(e.target.value as PrepaymentStrategy)}
                                                                                                                            className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
                                                                                                                          >
                                                                                                                            <option value={PrepaymentStrategy.REDUCE_TENURE}>Reduce Tenure</option>
                                                                                                                            <option value={PrepaymentStrategy.REDUCE_EMI}>Reduce EMI</option>
                                                                                                                          </CustomSelect>
                                                                                                                        </div>
                                                                                                                        <div>
                                                                                                                          <label className="block text-slate-300 mb-1">Extra Monthly Principal</label>
                                                                                                                          <input
                                                                                                                            type="text"
                                                                                                                            value={extraMonthlyPrincipal}
                                                                                                                            onChange={(e) => setExtraMonthlyPrincipal(e.target.value)}
                                                                                                                            className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono"
                                                                                                                          />
                                                                                                                        </div>
                                                                                                                        <div>
                                                                                                                          <label className="block text-slate-300 mb-1">One-Time Prepayment</label>
                                                                                                                          <input
                                                                                                                            type="text"
                                                                                                                            value={oneTimePrepayment}
                                                                                                                            onChange={(e) => setOneTimePrepayment(e.target.value)}
                                                                                                                            className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono"
                                                                                                                          />
                                                                                                                        </div>
                                                                                                                      </div>
                                                                                                                      <button
                                                                                                                        type="submit"
                                                                                                                        className="px-4 py-2 rounded-xl bg-cyan-500 text-slate-950 font-bold"
                                                                                                                      >
                                                                                                                        Simulate Payoff
                                                                                                                      </button>
                                                                                                                    </form>
                                                                                                                  )}

                                                                                                                  {debtSimResult && (
                                                                                                                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-3">
                                                                                                                      <div>
                                                                                                                        <span className="text-slate-400">Interest Saved</span>
                                                                                                                        <p className="font-mono font-bold text-emerald-400">
                                                                                                                          {MoneyUtil.format(debtSimResult.interestSavings, debtSimResult.currency)}
                                                                                                                        </p>
                                                                                                                      </div>
                                                                                                                      <div>
                                                                                                                        <span className="text-slate-400">Months Saved</span>
                                                                                                                        <p className="font-mono font-bold text-white">{debtSimResult.monthsSaved}m</p>
                                                                                                                      </div>
                                                                                                                      <div>
                                                                                                                        <span className="text-slate-400">Revised EMI</span>
                                                                                                                        <p className="font-mono font-bold text-cyan-300">
                                                                                                                          {MoneyUtil.format(debtSimResult.revisedEmi, debtSimResult.currency)}
                                                                                                                        </p>
                                                                                                                      </div>
                                                                                                                      <div>
                                                                                                                        <span className="text-slate-400">New Closure</span>
                                                                                                                        <p className="font-mono font-bold text-white">
                                                                                                                          {debtSimResult.revisedClosureDate.slice(0, 10)}
                                                                                                                        </p>
                                                                                                                      </div>
                                                                                                                    </div>
                                                                                                                  )}
                                                                                                                </div>
                                                                                                              </div>

                                                                                                              {/* Dedicated Retirement Calculator */}
                                                                                                              <div className="p-6 rounded-2xl bg-white dark:bg-[#111827] border border-slate-800 space-y-5 text-xs">
                                                                                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                                                                                  <div className="flex items-center gap-2">
                                                                                                                    <TrendingUp className="w-5 h-5 text-emerald-400" />
                                                                                                                    <h2 className="text-base font-bold text-white">Dedicated Retirement Calculator</h2>
                                                                                                                  </div>
                                                                                                                  <Link
                                                                                                                    href="/goals"
                                                                                                                    className="inline-flex items-center gap-1 text-cyan-400 hover:text-cyan-300 font-semibold"
                                                                                                                  >
                                                                                                                    Open 3-Scenario Wealth Simulator
                                                                                                                    <ArrowRight className="w-3.5 h-3.5" />
                                                                                                                  </Link>
                                                                                                                </div>

                                                                                                                <form
                                                                                                                  onSubmit={handleRunRetirementPlan}
                                                                                                                  className="grid grid-cols-2 sm:grid-cols-5 gap-3"
                                                                                                                >
                                                                                                                  <div>
                                                                                                                    <label className="block text-slate-400 mb-1">Current Age</label>
                                                                                                                    <input
                                                                                                                      type="number"
                                                                                                                      value={retCurrentAge}
                                                                                                                      onChange={(e) => setRetCurrentAge(Number(e.target.value) || 30)}
                                                                                                                      className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono"
                                                                                                                    />
                                                                                                                  </div>
                                                                                                                  <div>
                                                                                                                    <label className="block text-slate-400 mb-1">Retirement Age</label>
                                                                                                                    <input
                                                                                                                      type="number"
                                                                                                                      value={retAge}
                                                                                                                      onChange={(e) => setRetAge(Number(e.target.value) || 60)}
                                                                                                                      className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono"
                                                                                                                    />
                                                                                                                  </div>
                                                                                                                  <div>
                                                                                                                    <label className="block text-slate-400 mb-1">Life Expectancy</label>
                                                                                                                    <input
                                                                                                                      type="number"
                                                                                                                      value={retLifespan}
                                                                                                                      onChange={(e) => setRetLifespan(Number(e.target.value) || 85)}
                                                                                                                      className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono"
                                                                                                                    />
                                                                                                                  </div>
                                                                                                                  <div>
                                                                                                                    <label className="block text-slate-400 mb-1">Current Assets</label>
                                                                                                                    <input
                                                                                                                      type="text"
                                                                                                                      value={retAssets}
                                                                                                                      onChange={(e) => setRetAssets(e.target.value)}
                                                                                                                      className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono"
                                                                                                                    />
                                                                                                                  </div>
                                                                                                                  <div>
                                                                                                                    <label className="block text-slate-400 mb-1">Monthly Expense Now</label>
                                                                                                                    <input
                                                                                                                      type="text"
                                                                                                                      value={retMonthlyExp}
                                                                                                                      onChange={(e) => setRetMonthlyExp(e.target.value)}
                                                                                                                      className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono"
                                                                                                                    />
                                                                                                                  </div>
                                                                                                                  <div>
                                                                                                                    <label className="block text-slate-400 mb-1">Inflation (%)</label>
                                                                                                                    <input
                                                                                                                      type="text"
                                                                                                                      value={retInflation}
                                                                                                                      onChange={(e) => setRetInflation(e.target.value)}
                                                                                                                      className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono"
                                                                                                                    />
                                                                                                                  </div>
                                                                                                                  <div>
                                                                                                                    <label className="block text-slate-400 mb-1">Pre-Ret Return (%)</label>
                                                                                                                    <input
                                                                                                                      type="text"
                                                                                                                      value={retPreReturn}
                                                                                                                      onChange={(e) => setRetPreReturn(e.target.value)}
                                                                                                                      className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono"
                                                                                                                    />
                                                                                                                  </div>
                                                                                                                  <div>
                                                                                                                    <label className="block text-slate-400 mb-1">Post-Ret Return (%)</label>
                                                                                                                    <input
                                                                                                                      type="text"
                                                                                                                      value={retPostReturn}
                                                                                                                      onChange={(e) => setRetPostReturn(e.target.value)}
                                                                                                                      className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono"
                                                                                                                    />
                                                                                                                  </div>
                                                                                                                  <div>
                                                                                                                    <label className="block text-slate-400 mb-1">Monthly Contribution</label>
                                                                                                                    <input
                                                                                                                      type="text"
                                                                                                                      value={retContrib}
                                                                                                                      onChange={(e) => setRetContrib(e.target.value)}
                                                                                                                      className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-mono"
                                                                                                                    />
                                                                                                                  </div>
                                                                                                                  <div className="flex items-end">
                                                                                                                    <button
                                                                                                                      type="submit"
                                                                                                                      className="w-full py-2 rounded-xl bg-blue-600 text-white font-bold"
                                                                                                                    >
                                                                                                                      Calculate Plan
                                                                                                                    </button>
                                                                                                                  </div>
                                                                                                                </form>

                                                                                                                {retPlanResult && (
                                                                                                                  <div className="space-y-4">
                                                                                                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                                                                                                                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-800">
                                                                                                                        <span className="text-slate-400">Required Corpus (Nominal)</span>
                                                                                                                        <p className="font-mono font-bold text-white mt-0.5">
                                                                                                                          {MoneyUtil.format(retPlanResult.requiredCorpusNominal, currency)}
                                                                                                                        </p>
                                                                                                                      </div>
                                                                                                                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-800">
                                                                                                                        <span className="text-slate-400">Projected Corpus (Nominal)</span>
                                                                                                                        <p className="font-mono font-bold text-emerald-400 mt-0.5">
                                                                                                                          {MoneyUtil.format(retPlanResult.projectedCorpusNominal, currency)}
                                                                                                                        </p>
                                                                                                                      </div>
                                                                                                                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-800">
                                                                                                                        <span className="text-slate-400">Required Monthly Savings</span>
                                                                                                                        <p className="font-mono font-bold text-cyan-300 mt-0.5">
                                                                                                                          {MoneyUtil.format(retPlanResult.requiredMonthlyContribution, currency)}
                                                                                                                        </p>
                                                                                                                      </div>
                                                                                                                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-800">
                                                                                                                        <span className="text-slate-400">Sustainability</span>
                                                                                                                        <p className="font-mono font-bold text-white mt-0.5">
                                                                                                                          {retPlanResult.estimatedSustainableYears} /{' '}
                                                                                                                          {retPlanResult.retirementDurationYears} yrs
                                                                                                                        </p>
                                                                                                                      </div>
                                                                                                                    </div>

                                                                                                                    {isMounted && retirementChartData.length > 0 && (
                                                                                                                      <div className="h-64 w-full">
                                                                                                                        <ResponsiveContainer width="100%" height="100%">
                                                                                                                          <AreaChart data={retirementChartData}>
                                                                                                                            <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                                                                                                                            <XAxis dataKey="age" stroke="#64748B" fontSize={11} />
                                                                                                                            <YAxis stroke="#64748B" fontSize={11} width={75} />
                                                                                                                            <Tooltip content={<RetirementTooltip />} />
                                                                                                                            <Area
                                                                                                                              type="monotone"
                                                                                                                              dataKey="Nominal"
                                                                                                                              stroke="#10B981"
                                                                                                                              fill="#10B981"
                                                                                                                              fillOpacity={0.15}
                                                                                                                            />
                                                                                                                            <Area
                                                                                                                              type="monotone"
                                                                                                                              dataKey="Real"
                                                                                                                              stroke="#06B6D4"
                                                                                                                              fill="#06B6D4"
                                                                                                                              fillOpacity={0.1}
                                                                                                                            />
                                                                                                                          </AreaChart>
                                                                                                                        </ResponsiveContainer>
                                                                                                                      </div>
                                                                                                                    )}

                                                                                                                    <p className="text-[11px] text-slate-400">{retPlanResult.disclaimer}</p>
                                                                                                                  </div>
                                                                                                                )}
                                                                                                              </div>
                                                                                                            </div>
                                                                                                          )}
                                                                                                      </div>
                                                                                                      );
}

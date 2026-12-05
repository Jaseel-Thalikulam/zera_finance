/**
 * WealthOS - Financial Goals, Savings Planner & Wealth Projections Types
 * Client-safe interfaces shared across services, API routes, and UI components.
 */

import {
  Currency,
  GoalContributionStatus,
  GoalContributionType,
  GoalHealthStatus,
  GoalPriority,
  GoalStatus,
  GoalType,
  PrepaymentStrategy,
} from './enums';

export interface FinancialGoalItem {
  id: string;
  name: string;
  description?: string;
  goalType: GoalType;
  targetAmount: string;
  inflationAdjustedTarget: string;
  currency: Currency;
  manualAmount: string;
  linkedValue: string;
  effectiveCurrentAmount: string;
  remainingAmount: string;
  progressPercentage: number;
  startDate: string;
  targetDate: string;
  monthsRemaining: number;
  priority: GoalPriority;
  expectedAnnualReturnRate: string;
  inflationRate: string;
  monthlyContributionTarget: string;
  requiredMonthlyContribution: string;
  monthlyGap: string;
  estimatedCompletionDate?: string | null;
  estimatedMonthsToGoal?: number | null;
  healthStatus: GoalHealthStatus;
  linkedAccountIds: string[];
  linkedHoldingIds: string[];
  linkedAssetIds: string[];
  status: GoalStatus;
  isEstimate: true;
  version: number;
}

export interface GoalsOverviewSummary {
  currency: Currency;
  activeGoalCount: number;
  achievedGoalCount: number;
  totalTargetAmount: string;
  totalFundedAmount: string;
  overallProgressPercentage: number;
  totalRequiredMonthlySavings: string;
  totalPlannedMonthlySavings: string;
  goals: FinancialGoalItem[];
}

export interface WealthScenarioYearPoint {
  year: number;
  calendarYear: number;
  conservativeNominal: string;
  conservativeReal: string;
  moderateNominal: string;
  moderateReal: string;
  optimisticNominal: string;
  optimisticReal: string;
  totalContributed: string;
}

export interface WealthScenarioOutcome {
  scenarioName: 'Conservative' | 'Moderate' | 'Optimistic';
  annualReturnRate: string;
  projectedNominalEndValue: string;
  projectedRealEndValue: string;
  totalContributed: string;
  projectedGrowth: string;
  estimatedYearsToFI?: number | null;
  estimatedFIYear?: number | null;
}

export interface WealthProjectionData {
  isEstimate: true;
  disclaimer: string;
  currency: Currency;
  baselineNetWorth: string;
  baselineMonthlySurplus: string;
  usedMonthlySavings: string;
  horizonYears: number;
  inflationRate: string;
  safeWithdrawalRate: string;
  estimatedAnnualExpenses: string;
  fiTargetCorpus: string;
  scenarios: WealthScenarioOutcome[];
  yearlySeries: WealthScenarioYearPoint[];
}

export interface DashboardGoalsSummary {
  currency: Currency;
  activeGoalCount: number;
  achievedGoalCount: number;
  totalTargetAmount: string;
  totalFundedAmount: string;
  overallProgressPercentage: number;
  topGoal?: {
    id: string;
    name: string;
    progressPercentage: number;
    healthStatus: GoalHealthStatus;
    remainingAmount: string;
  } | null;
}

export interface GoalContributionItem {
  id: string;
  goalId: string;
  amount: string;
  currency: Currency;
  contributionDate: string;
  contributionType: GoalContributionType;
  sourceType: 'ACCOUNT' | 'INVESTMENT_HOLDING' | 'ASSET' | 'MANUAL';
  sourceId?: string | null;
  sourceLabel?: string;
  notes?: string;
  idempotencyKey?: string;
  status: GoalContributionStatus;
  isReversal: boolean;
  reversalReferenceId?: string | null;
  reversedByContributionId?: string | null;
  reversedAt?: string | null;
  createdAt: string;
}

export interface GoalLinkedSourceSummary {
  id: string;
  sourceType: 'ACCOUNT' | 'INVESTMENT_HOLDING' | 'ASSET';
  name: string;
  currency: Currency;
  currentValue: string;
}

export interface GoalProgressPoint {
  date: string;
  deltaAmount: string;
  cumulativeManualAmount: string;
  cumulativeEffectiveAmount: string;
}

export interface GoalDetailData {
  goal: FinancialGoalItem;
  contributions: GoalContributionItem[];
  linkedSources: GoalLinkedSourceSummary[];
  progressHistory: GoalProgressPoint[];
}

export interface SavingsCapacityData {
  isEstimate: true;
  disclaimer: string;
  currency: Currency;
  lookbackMonths: number;
  periodStart: string;
  periodEnd: string;
  averageMonthlyIncome: string;
  averageMonthlyExpenses: string;
  averageMonthlyInvestmentContributions: string;
  monthlyDebtCommitments: string;
  monthlyRecurringIncome: string;
  monthlyRecurringExpenses: string;
  monthlySubscriptionCommitments: string;
  monthlyRecurringCommitments: string;
  monthlyBudgetAllocations: string;
  estimatedMonthlySavingsCapacity: string;
  recommendedMaxGoalContribution: string;
  historicalSavingsRate: number;
  forecastSavingsRate: number;
  assumptions: string[];
}

export interface DebtSimulationData {
  isSimulation: true;
  readOnly: true;
  disclaimer: string;
  loanId: string;
  loanName: string;
  currency: Currency;
  strategy: PrepaymentStrategy;
  currentOutstandingPrincipal: string;
  currentEmi: string;
  originalClosureDate: string;
  revisedClosureDate: string;
  revisedEmi: string;
  originalRemainingInterest: string;
  simulatedRemainingInterest: string;
  interestSavings: string;
  monthsSaved: number;
  totalAdditionalContribution: string;
  extraMonthlyPrincipal: string;
  oneTimePrepayment: string;
  assumptions: string[];
}

export interface RetirementProjectionYearPoint {
  age: number;
  yearOffset: number;
  phase: 'ACCUMULATION' | 'RETIREMENT';
  nominalBalance: string;
  realBalance: string;
}

export interface RetirementPlanData {
  isEstimate: true;
  disclaimer: string;
  currency: Currency;
  currentAge: number;
  retirementAge: number;
  lifeExpectancy: number;
  yearsUntilRetirement: number;
  retirementDurationYears: number;
  currentRetirementAssets: string;
  currentMonthlyExpenses: string;
  inflationAdjustedMonthlyExpense: string;
  inflationAdjustedAnnualExpense: string;
  requiredCorpusNominal: string;
  requiredCorpusReal: string;
  projectedCorpusNominal: string;
  projectedCorpusReal: string;
  shortfallOrSurplusNominal: string;
  shortfallOrSurplusReal: string;
  isOnTrack: boolean;
  requiredMonthlyContribution: string;
  existingMonthlyContribution: string;
  estimatedSustainableYears: number;
  corpusDepletedAge: number | null;
  yearlyTrajectory: RetirementProjectionYearPoint[];
  assumptions: string[];
}

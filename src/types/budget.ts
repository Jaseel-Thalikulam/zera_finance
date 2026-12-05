/**
 * WealthOS - Budget & Monthly Financial Planning Types
 * Client-safe interfaces shared between BudgetService, API routes, and UI components.
 */

import {
  BudgetPeriodType,
  BudgetRolloverOverspendPolicy,
  BudgetSpendingStatus,
  BudgetStatus,
  Currency,
} from './enums';

export interface BudgetCategoryPerformance {
  categoryId: string;
  categoryName: string;
  categoryIcon?: string;
  categoryColor?: string;
  parentCategoryId?: string;
  allocatedAmount: string;
  rolloverAmount: string;
  effectiveLimit: string;
  actualSpending: string;
  remainingAmount: string;
  overspentAmount: string;
  utilizationPercentage: number;
  status: BudgetSpendingStatus;
  rolloverEnabled: boolean;
  projectedSpending: string;
  likelyToExceed: boolean;
  notes?: string;
}

export interface BudgetCategoryRiskItem {
  categoryId: string;
  categoryName: string;
  projectedSpending: string;
  effectiveLimit: string;
  status: BudgetSpendingStatus;
}

export interface BudgetSpendingPace {
  isEstimate: true;
  totalDaysInMonth: number;
  elapsedDays: number;
  remainingDays: number;
  averageDailySpending: string;
  actualSpendingSoFar: string;
  expectedMonthEndSpending: string;
  projectedRemainingBudget: string;
  projectedOverspendAmount: string;
  insufficientData: boolean;
  categoriesAtRisk: BudgetCategoryRiskItem[];
}

export interface BudgetUpcomingCommitments {
  isEstimate: true;
  totalUpcomingExpense: string;
  forecastedTotalSpending: string;
  forecastedOverspendAmount: string;
  categoriesAtRiskOfOverspend: Array<{
    categoryId: string;
    categoryName: string;
    actualSpending: string;
    upcomingCommitment: string;
    forecastedTotal: string;
    effectiveLimit: string;
  }>;
}

export interface BudgetSummaryData {
  id: string;
  name: string;
  currency: Currency;
  periodType: BudgetPeriodType;
  year: number;
  month: number;
  financialYearLabel: string;
  periodStart: string;
  periodEnd: string;
  status: BudgetStatus;
  version: number;
  overallLimit: string;
  totalRolloverAmount: string;
  effectiveOverallLimit: string;
  totalAllocated: string;
  unallocatedAmount: string;
  actualSpending: string;
  unallocatedSpending: string;
  remainingBudget: string;
  overspentAmount: string;
  utilizationPercentage: number;
  spendingStatus: BudgetSpendingStatus;
  rolloverConfig: {
    enabled: boolean;
    overspendPolicy: BudgetRolloverOverspendPolicy;
    maxCarryoverPercent: number | null;
  };
  alertThresholds: {
    approachingPercent: number;
    exhaustedPercent: number;
  };
  categories: BudgetCategoryPerformance[];
  pace: BudgetSpendingPace;
  upcomingCommitments?: BudgetUpcomingCommitments;
  createdAt: string;
  updatedAt: string;
}

export interface BudgetListItem {
  id: string;
  name: string;
  currency: Currency;
  periodType: BudgetPeriodType;
  year: number;
  month: number;
  financialYearLabel: string;
  status: BudgetStatus;
  version: number;
  overallLimit: string;
  totalAllocated: string;
  unallocatedAmount: string;
  actualSpending: string;
  remainingBudget: string;
  utilizationPercentage: number;
  spendingStatus: BudgetSpendingStatus;
  rolloverEnabled: boolean;
  categoryCount: number;
  updatedAt: string;
}

export interface DashboardBudgetCompactSummary {
  hasActiveBudget: boolean;
  budgetId?: string;
  budgetName?: string;
  year?: number;
  month?: number;
  currency?: Currency;
  overallLimit?: string;
  effectiveOverallLimit?: string;
  actualSpending?: string;
  remainingBudget?: string;
  utilizationPercentage?: number;
  spendingStatus?: BudgetSpendingStatus;
  approachingCategories: {
    categoryId: string;
    categoryName: string;
    utilizationPercentage: number;
    status: BudgetSpendingStatus;
    remainingAmount: string;
  }[];
}

/**
 * WealthOS - Phase 7.2 Decision Intelligence & Interactive Planning Types
 */

import {
  AffordabilityClassification,
  Currency,
  DataConfidence,
  PurchaseCategory,
  RecommendationCategory,
  RecommendationPriority,
} from './enums';

export interface OwnershipCostBreakdown {
  fuelOrUtilities: string;
  insurance: string;
  maintenance: string;
  parkingOrPropertyTax: string;
  otherRecurring: string;
}

export interface OneTimeCostBreakdown {
  registrationOrStampDuty: string;
  processingFees: string;
  otherOneTime: string;
}

export interface PurchaseInputPayload {
  purchaseCategory: PurchaseCategory;
  name?: string;
  purchasePrice: string;
  downPayment: string;
  annualInterestRate: string;
  tenureMonths: number;
  expectedPurchaseDate?: string;
  oneTimeCosts?: Partial<OneTimeCostBreakdown>;
  monthlyOwnershipCosts?: Partial<OwnershipCostBreakdown>;
  currency?: Currency;
}

export interface PurchaseAmortizationSummary {
  loanAmount: string;
  proposedEmi: string;
  totalInterestPayable: string;
  totalLoanRepayment: string;
  totalPurchaseOutlay: string;
  firstYearPrincipal: string;
  firstYearInterest: string;
}

export interface PurchaseFinancialContext {
  currency: Currency;
  averageMonthlyIncome: string;
  averageMonthlyExpenses: string;
  currentMonthlySavingsCapacity: string;
  existingMonthlyDebtEmi: string;
  creditCardOutstanding: string;
  monthlyRecurringCommitments: string;
  monthlyInvestmentCommitments: string;
  monthlyGoalContributions: string;
  currentLiquidAssets: string;
  currentNetWorth: string;
  currentEmergencyFundMonths: number;
  hasSufficientHistory: boolean;
}

export interface PurchaseGoalImpact {
  activeGoalCount: number;
  totalRequiredGoalMonthlySavings: string;
  postPurchaseAvailableForGoals: string;
  goalShortfallMonthly: string;
  impactsExistingGoals: boolean;
}

export interface BuyNowVsSaveLaterComparison {
  buyNowLoanAmount: string;
  buyNowTotalInterest: string;
  buyNowClassification: AffordabilityClassification;
  waitMonthsToReachComfortableLiquidity: number | null;
  projectedAdditionalDownPayment: string;
  saveLaterLoanAmount: string;
  saveLaterEmi: string;
  saveLaterTotalInterest: string;
  estimatedInterestSavedByWaiting: string;
}

export interface PurchaseAffordabilityResult {
  isSimulation: true;
  readOnly: true;
  disclaimer: string;
  currency: Currency;
  purchaseCategory: PurchaseCategory;
  scenarioLabel: string;
  classification: AffordabilityClassification;
  classificationReasons: string[];
  amortization: PurchaseAmortizationSummary;
  monthlyOwnershipCostTotal: string;
  oneTimeCostTotal: string;
  totalUpfrontCashRequired: string;
  projectedMonthlySurplusAfterPurchase: string;
  debtToIncomeRatioPercentage: number;
  remainingLiquidAssetsAfterPurchase: string;
  postPurchaseEmergencyFundMonths: number;
  goalImpact: PurchaseGoalImpact;
  context: PurchaseFinancialContext;
  buyNowVsSaveLater?: BuyNowVsSaveLaterComparison;
  dataSources: {
    actuals: string[];
    userAssumptions: string[];
    estimates: string[];
  };
}

export interface PurchaseComparisonResponse {
  isSimulation: true;
  readOnly: true;
  disclaimer: string;
  baseline: PurchaseAffordabilityResult;
  scenarios: PurchaseAffordabilityResult[];
}

export interface FinancialFingerprint {
  baselineMonthlyIncome: string;
  baselineMonthlySurplus: string;
  liquidAssets: string;
  monthlyDebtCommitments: string;
  totalInvestmentValue?: string;
  totalLiabilities?: string;
  requiredGoalMonthlySavings?: string;
  calculatedAt: string;
}

export interface SavedPurchaseScenarioItem {
  id: string;
  name: string;
  purchaseCategory: PurchaseCategory;
  currency: Currency;
  inputAssumptions: PurchaseInputPayload;
  snapshotResult: PurchaseAffordabilityResult;
  financialFingerprint: FinancialFingerprint;
  isStale: boolean;
  staleReasons: string[];
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface HealthDimensionScore {
  key: string;
  label: string;
  score: number | null; // null if insufficient data
  maxScore: number;
  weight: number;
  hasSufficientData: boolean;
  confidence: DataConfidence;
  explanation: string;
  formula: string;
}

export interface FinancialHealthReport {
  isEstimate: true;
  disclaimer: string;
  currency: Currency;
  lookbackMonths: number;
  periodStart: string;
  periodEnd: string;
  overallScore: number;
  maxPossibleScore: number;
  dataCoveragePercentage: number;
  confidence: DataConfidence;
  cashFlowHealth: {
    monthlyIncome: string;
    monthlyExpenses: string;
    monthlySavings: string;
    savingsRatePercentage: number;
    incomeStabilityNote: string;
  };
  debtHealth: {
    totalLoanOutstanding: string;
    monthlyEmiCommitments: string;
    creditCardOutstanding: string;
    debtToIncomePercentage: number;
    monthlyInterestBurdenEstimate: string;
  };
  liquidityHealth: {
    liquidAssets: string;
    netLiquidPosition: string;
    monthlyEssentialExpenses: string;
    emergencyFundCoverageMonths: number;
    nearTermCommitments: string;
  };
  investmentHealth: {
    totalPortfolioValue: string;
    uninvestedAccountCash: string;
    allocationByAssetClass: Array<{ assetClass: string; value: string; percentage: number }>;
    highestConcentrationClass: string | null;
    highestConcentrationPercentage: number;
    recentContributionMonths: number;
  };
  goalHealth: {
    activeGoals: number;
    onTrackGoals: number;
    atRiskGoals: number;
    behindGoals: number;
    requiredMonthlyContributions: string;
    availableSavingsCapacity: string;
  };
  dimensions: HealthDimensionScore[];
}

export interface WealthOpportunityItem {
  id: string;
  title: string;
  description: string;
  category: RecommendationCategory;
  priority: RecommendationPriority;
  supportingEvidence: string;
  ruleOrCalculation: string;
  estimatedMonthlyImpact: string;
  estimatedAnnualImpact: string;
  risksAndTradeoffs: string;
  requiredAction: string;
  confidence: DataConfidence;
  reportingPeriod: string;
}

export interface WealthOpportunitiesReport {
  isEstimate: true;
  disclaimer: string;
  currency: Currency;
  lookbackMonths: number;
  generatedAt: string;
  opportunities: WealthOpportunityItem[];
}

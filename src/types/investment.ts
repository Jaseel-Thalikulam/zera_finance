/**
 * WealthOS - Investments, Assets & Net Worth Types
 * Client-safe interfaces shared across services, API routes, and UI components.
 */

import {
  AssetStatus,
  AssetType,
  CompoundingFrequency,
  CostBasisMethod,
  Currency,
  InvestmentAssetClass,
  InvestmentHoldingStatus,
  InvestmentInstrumentType,
  InvestmentTransactionStatus,
  InvestmentTransactionType,
} from './enums';

export interface InvestmentHoldingItem {
  id: string;
  instrumentId: string;
  investmentName: string;
  assetClass: InvestmentAssetClass;
  instrumentType: InvestmentInstrumentType;
  symbol?: string;
  exchange?: string;
  isin?: string;
  schemeCode?: string;
  folioNumberMasked?: string;
  accountId?: string | null;
  accountName?: string;
  costBasisMethod: CostBasisMethod;
  quantity: string;
  averageCost: string;
  totalCostBasis: string;
  realizedGainLoss: string;
  currentPrice: string;
  currentValue: string;
  unrealizedGainLoss: string;
  unrealizedReturnPercentage: number;
  dividendAndInterestIncome: string;
  totalReturn: string;
  xirrPercentage?: number | null;
  currency: Currency;
  acquisitionDate: string;
  lastValuationDate?: string | null;
  fixedDepositDetails?: {
    institutionName?: string;
    principal?: string;
    interestRate?: string;
    compoundingFrequency?: CompoundingFrequency;
    startDate?: string;
    maturityDate?: string;
    expectedMaturityValue?: string;
    estimatedAccruedInterest?: string;
  };
  status: InvestmentHoldingStatus;
  version: number;
}

export interface InvestmentTransactionItem {
  id: string;
  holdingId: string;
  holdingName?: string;
  accountId?: string | null;
  accountName?: string;
  transactionType: InvestmentTransactionType;
  transactionDate: string;
  quantity: string;
  unitPrice: string;
  grossAmount: string;
  fees: string;
  taxes: string;
  netAmount: string;
  realizedGainLoss: string;
  splitRatio?: string | null;
  currency: Currency;
  linkedLedgerTransactionId?: string | null;
  status: InvestmentTransactionStatus;
  notes?: string;
  createdAt: string;
}

export interface InvestmentValuationItem {
  id: string;
  holdingId: string;
  valuationDate: string;
  quantity: string;
  unitPrice: string;
  marketValue: string;
  costBasis: string;
  unrealizedGainLoss: string;
  currency: Currency;
  valuationSource: string;
  isManual: boolean;
  notes?: string;
}

export interface AssetItem {
  id: string;
  name: string;
  assetType: AssetType;
  institutionName?: string;
  acquisitionDate: string;
  acquisitionCost: string;
  currentValuation: string;
  unrealizedGainLoss: string;
  currency: Currency;
  valuationDate: string;
  ownershipPercentage: number;
  maturityDate?: string | null;
  isLiquid: boolean;
  valuationHistory: Array<{
    valuationDate: string;
    valuation: string;
    notes?: string;
  }>;
  notes?: string;
  status: AssetStatus;
  version: number;
}

export interface PortfolioAllocationItem {
  assetClass: InvestmentAssetClass;
  label: string;
  marketValue: string;
  costBasis: string;
  percentage: number;
  holdingCount: number;
}

export interface PortfolioAnalyticsData {
  currency: Currency;
  hasMixedCurrencies: boolean;
  nonPrimaryCurrencies: string[];
  totalInvestedCostBasis: string;
  totalCurrentValue: string;
  totalUnrealizedGainLoss: string;
  totalUnrealizedReturnPercentage: number;
  totalRealizedGainLoss: string;
  totalInvestmentIncome: string;
  totalInvestmentReturn: string;
  allocations: PortfolioAllocationItem[];
  topPerformers: InvestmentHoldingItem[];
  underperformers: InvestmentHoldingItem[];
  performanceHistory: Array<{
    date: string;
    marketValue: string;
    costBasis: string;
  }>;
}

export interface DashboardNetWorthSummary {
  currency: Currency;
  hasMixedCurrencies: boolean;
  nonPrimaryCurrencies: string[];
  totalLiquidAssets: string;
  totalInvestmentValue: string;
  totalTrackedAssetsValue: string;
  totalAssets: string;
  totalCreditCardDebt: string;
  totalLoanPrincipal: string;
  totalLiabilities: string;
  netWorth: string;
}

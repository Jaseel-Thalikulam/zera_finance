/**
 * WealthOS - Domain Model Interfaces
 * Strongly-typed definitions for database documents.
 */

import { Types } from 'mongoose';
import {
  AccountType,
  AssetStatus,
  AssetType,
  AuditAction,
  AuditEntityType,
  BudgetPeriodType,
  BudgetRolloverOverspendPolicy,
  BudgetStatus,
  CategoryType,
  CompoundingFrequency,
  CostBasisMethod,
  Currency,
  ImportBatchStatus,
  ImportFileType,
  InterestCalculationMethod,
  InvestmentAssetClass,
  InvestmentHoldingStatus,
  InvestmentInstrumentType,
  InvestmentTransactionStatus,
  InvestmentTransactionType,
  LoanInstallmentStatus,
  LoanPaymentType,
  LoanRepaymentStatus,
  LoanStatus,
  LoanType,
  OccurrenceStatus,
  PrepaymentStrategy,
  RecurrenceExecutionMode,
  RecurrenceFrequency,
  RecurrenceMissedPolicy,
  RecurringStatus,
  SubscriptionStatus,
  TransactionSource,
  TransactionStatus,
  TransactionType,
  TransferStatus,
  UserRole,
} from './enums';

export interface IUser {
  _id: Types.ObjectId;
  name: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  currency: Currency;
  timezone: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface IAccount {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  name: string;
  accountType: AccountType;
  currency: Currency;
  openingBalance: Types.Decimal128;
  currentBalance?: Types.Decimal128;
  institutionName?: string;
  accountNumberLast4?: string;
  description?: string;
  color?: string;
  icon?: string;
  isActive: boolean;
  isArchived: boolean;
  creditCardDetails?: {
    creditLimit?: Types.Decimal128 | null;
    statementDayOfMonth?: number | null;
    paymentDueDayOfMonth?: number | null;
    latestStatementBalance?: Types.Decimal128 | null;
    minimumAmountDue?: Types.Decimal128 | null;
    statementGeneratedAt?: Date | null;
  };
  createdAt: Date;
  updatedAt: Date;
}

export interface ICategory {
  _id: Types.ObjectId;
  userId?: Types.ObjectId | null; // Null indicates a system-wide default category
  name: string;
  type: CategoryType;
  parentId?: Types.ObjectId | null;
  icon: string;
  color: string;
  isDefault: boolean;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface ITransactionSplit {
  categoryId: Types.ObjectId;
  amount: Types.Decimal128;
  description?: string;
}

export interface ITransaction {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  accountId: Types.ObjectId;
  categoryId?: Types.ObjectId | null;
  type: TransactionType;
  amount: Types.Decimal128;
  currency: Currency;
  description: string;
  transactionDate: Date;
  source: TransactionSource;
  status: TransactionStatus;
  transferGroupId?: Types.ObjectId | null;
  originalTransactionId?: Types.ObjectId | null;
  importBatchId?: Types.ObjectId | null;
  payee?: string;
  notes?: string;
  tags: string[];
  splits?: ITransactionSplit[];
  metadata?: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

export interface ITransferGroup {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  sourceAccountId: Types.ObjectId;
  destinationAccountId: Types.ObjectId;
  sourceTransactionId?: Types.ObjectId | null;
  destinationTransactionId?: Types.ObjectId | null;
  amount: Types.Decimal128;
  currency: Currency;
  transactionDate: Date;
  description: string;
  status: TransferStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface IImportBatch {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  accountId: Types.ObjectId;
  filename: string;
  fileType: ImportFileType;
  fileHash?: string;
  fileSize?: number;
  mimeType?: string;
  totalRows: number;
  validRows?: number;
  invalidRows?: number;
  successfulRows: number;
  duplicateRows: number;
  duplicateCandidates?: number;
  skippedRows?: number;
  failedRows: number;
  totalDebit?: string;
  totalCredit?: string;
  status: ImportBatchStatus;
  errorSummary?: string;
  columnMapping?: Record<string, string>;
  mappingConfiguration?: Record<string, string>;
  rawHeaders?: string[];
  sampleRows?: Record<string, unknown>[];
  metadata?: Record<string, unknown>;
  createdAt: Date;
  completedAt?: Date;
  updatedAt: Date;
}

export interface IAuditLog {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  entityType: AuditEntityType;
  entityId: Types.ObjectId;
  action: AuditAction;
  previousValues?: Record<string, unknown>;
  newValues?: Record<string, unknown>;
  ipAddress?: string;
  userAgent?: string;
  createdAt: Date;
}

export interface ISession {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  tokenHash: string;
  expiresAt: Date;
  createdAt: Date;
  lastUsedAt: Date;
  ipAddress?: string;
  userAgent?: string;
}

export interface IBudgetAllocation {
  categoryId: Types.ObjectId;
  limit: Types.Decimal128;
  rolloverEnabled: boolean;
  notes?: string;
}

export interface IBudgetRolloverConfig {
  enabled: boolean;
  overspendPolicy: BudgetRolloverOverspendPolicy;
  maxCarryoverPercent?: number | null;
}

export interface IBudgetAlertThresholds {
  approachingPercent: number;
  exhaustedPercent: number;
}

export interface IBudget {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  name: string;
  currency: Currency;
  periodType: BudgetPeriodType;
  year: number;
  month: number;
  periodStart: Date;
  periodEnd: Date;
  overallLimit: Types.Decimal128;
  allocations: IBudgetAllocation[];
  rolloverConfig: IBudgetRolloverConfig;
  alertThresholds: IBudgetAlertThresholds;
  status: BudgetStatus;
  idempotencyKey?: string;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface IRecurringTransaction {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  name: string;
  description: string;
  type: TransactionType;
  amount: Types.Decimal128;
  currency: Currency;
  accountId: Types.ObjectId;
  destinationAccountId?: Types.ObjectId | null;
  categoryId?: Types.ObjectId | null;
  frequency: RecurrenceFrequency;
  interval: number;
  anchorDayOfMonth: number;
  startDate: Date;
  endDate?: Date | null;
  nextOccurrenceDate?: Date | null;
  lastExecutedDate?: Date | null;
  executionMode: RecurrenceExecutionMode;
  missedPolicy: RecurrenceMissedPolicy;
  reminderConfig: {
    enabled: boolean;
    daysBefore: number;
  };
  status: RecurringStatus;
  subscriptionId?: Types.ObjectId | null;
  loanId?: Types.ObjectId | null;
  holdingId?: Types.ObjectId | null;
  idempotencyKey?: string;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface IRecurringOccurrence {
  _id: Types.ObjectId;
  recurringTransactionId: Types.ObjectId;
  userId: Types.ObjectId;
  scheduledDate: Date;
  amount: Types.Decimal128;
  status: OccurrenceStatus;
  generatedTransactionId?: Types.ObjectId | null;
  generatedTransferGroupId?: Types.ObjectId | null;
  executedAt?: Date | null;
  errorMessage?: string | null;
  retryCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface ISubscription {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  name: string;
  merchantName: string;
  amount: Types.Decimal128;
  currency: Currency;
  billingFrequency: RecurrenceFrequency;
  interval: number;
  nextBillingDate?: Date | null;
  accountId: Types.ObjectId;
  categoryId: Types.ObjectId;
  startDate: Date;
  endDate?: Date | null;
  cancellationDate?: Date | null;
  status: SubscriptionStatus;
  notes?: string;
  recurringTransactionId: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export interface ILoan {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  name: string;
  lenderName: string;
  loanType: LoanType;
  originalPrincipal: Types.Decimal128;
  outstandingPrincipal: Types.Decimal128;
  currency: Currency;
  annualInterestRate: Types.Decimal128;
  interestMethod: InterestCalculationMethod;
  startDate: Date;
  firstPaymentDate: Date;
  maturityDate: Date;
  nextDueDate?: Date | null;
  tenureInstallments: number;
  emiAmount: Types.Decimal128;
  paymentFrequency: RecurrenceFrequency;
  paymentAccountId: Types.ObjectId;
  interestCategoryId?: Types.ObjectId | null;
  recurringTransactionId?: Types.ObjectId | null;
  status: LoanStatus;
  notes?: string;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface ILoanInstallment {
  _id: Types.ObjectId;
  loanId: Types.ObjectId;
  userId: Types.ObjectId;
  installmentNumber: number;
  dueDate: Date;
  openingPrincipal: Types.Decimal128;
  emiAmount: Types.Decimal128;
  principalComponent: Types.Decimal128;
  interestComponent: Types.Decimal128;
  closingPrincipal: Types.Decimal128;
  paidAmount: Types.Decimal128;
  paidPrincipal: Types.Decimal128;
  paidInterest: Types.Decimal128;
  status: LoanInstallmentStatus;
  actualPaymentDate?: Date | null;
  linkedRepaymentId?: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ILoanRepayment {
  _id: Types.ObjectId;
  loanId: Types.ObjectId;
  userId: Types.ObjectId;
  installmentId?: Types.ObjectId | null;
  paymentAccountId: Types.ObjectId;
  paymentType: LoanPaymentType;
  totalAmount: Types.Decimal128;
  principalComponent: Types.Decimal128;
  interestComponent: Types.Decimal128;
  lateFeeComponent: Types.Decimal128;
  paymentDate: Date;
  prepaymentStrategy?: PrepaymentStrategy | null;
  estimatedInterestSaved?: Types.Decimal128 | null;
  principalTransactionId?: Types.ObjectId | null;
  interestTransactionId?: Types.ObjectId | null;
  lateFeeTransactionId?: Types.ObjectId | null;
  status: LoanRepaymentStatus;
  idempotencyKey?: string | null;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface IInvestmentInstrument {
  _id: Types.ObjectId;
  userId?: Types.ObjectId | null;
  name: string;
  assetClass: InvestmentAssetClass;
  instrumentType: InvestmentInstrumentType;
  symbol?: string;
  exchange?: string;
  isin?: string;
  schemeCode?: string;
  currency: Currency;
  externalProvider?: string;
  externalInstrumentId?: string;
  metadata?: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

export interface IInvestmentHolding {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  instrumentId: Types.ObjectId;
  accountId?: Types.ObjectId | null;
  assetClass: InvestmentAssetClass;
  investmentName: string;
  folioNumberMasked?: string;
  costBasisMethod: CostBasisMethod;
  quantity: Types.Decimal128;
  averageCost: Types.Decimal128;
  totalCostBasis: Types.Decimal128;
  realizedGainLoss: Types.Decimal128;
  currentPrice: Types.Decimal128;
  currentValue: Types.Decimal128;
  currency: Currency;
  acquisitionDate: Date;
  lastValuationDate?: Date | null;
  fixedDepositDetails?: {
    institutionName?: string;
    principal?: Types.Decimal128;
    interestRate?: Types.Decimal128;
    compoundingFrequency?: CompoundingFrequency;
    startDate?: Date;
    maturityDate?: Date;
    expectedMaturityValue?: Types.Decimal128;
    prematurePenaltyRate?: Types.Decimal128;
  };
  status: InvestmentHoldingStatus;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface IInvestmentTransaction {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  holdingId: Types.ObjectId;
  instrumentId: Types.ObjectId;
  accountId?: Types.ObjectId | null;
  transactionType: InvestmentTransactionType;
  transactionDate: Date;
  quantity: Types.Decimal128;
  unitPrice: Types.Decimal128;
  grossAmount: Types.Decimal128;
  fees: Types.Decimal128;
  taxes: Types.Decimal128;
  netAmount: Types.Decimal128;
  realizedGainLoss: Types.Decimal128;
  splitRatio?: Types.Decimal128 | null;
  currency: Currency;
  linkedLedgerTransactionId?: Types.ObjectId | null;
  status: InvestmentTransactionStatus;
  idempotencyKey?: string | null;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface IInvestmentValuation {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  holdingId: Types.ObjectId;
  valuationDate: Date;
  quantity: Types.Decimal128;
  unitPrice: Types.Decimal128;
  marketValue: Types.Decimal128;
  costBasis: Types.Decimal128;
  unrealizedGainLoss: Types.Decimal128;
  currency: Currency;
  valuationSource: string;
  isManual: boolean;
  notes?: string;
  createdAt: Date;
}

export interface IAssetValuationEntry {
  valuationDate: Date;
  valuation: Types.Decimal128;
  notes?: string;
}

export interface IAsset {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  name: string;
  assetType: AssetType;
  institutionName?: string;
  acquisitionDate: Date;
  acquisitionCost: Types.Decimal128;
  currentValuation: Types.Decimal128;
  currency: Currency;
  valuationDate: Date;
  ownershipPercentage: number;
  maturityDate?: Date | null;
  isLiquid: boolean;
  valuationHistory: IAssetValuationEntry[];
  notes?: string;
  status: AssetStatus;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

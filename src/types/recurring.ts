/**
 * WealthOS - Recurring Transactions & Subscriptions Types
 * Client-safe interfaces shared across services, API routes, and UI components.
 */

import {
  Currency,
  OccurrenceStatus,
  RecurrenceExecutionMode,
  RecurrenceFrequency,
  RecurrenceMissedPolicy,
  RecurringStatus,
  SubscriptionStatus,
  TransactionType,
} from './enums';

export interface RecurringTransactionItem {
  id: string;
  name: string;
  description: string;
  type: TransactionType;
  amount: string;
  currency: Currency;
  accountId: string;
  accountName?: string;
  destinationAccountId?: string | null;
  destinationAccountName?: string | null;
  categoryId?: string | null;
  categoryName?: string | null;
  frequency: RecurrenceFrequency;
  interval: number;
  anchorDayOfMonth: number;
  startDate: string;
  endDate?: string | null;
  nextOccurrenceDate?: string | null;
  lastExecutedDate?: string | null;
  executionMode: RecurrenceExecutionMode;
  missedPolicy: RecurrenceMissedPolicy;
  reminderConfig: {
    enabled: boolean;
    daysBefore: number;
  };
  status: RecurringStatus;
  subscriptionId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RecurringOccurrenceItem {
  id: string;
  recurringTransactionId: string;
  recurringName?: string;
  type?: TransactionType;
  currency?: Currency;
  accountName?: string;
  categoryName?: string;
  scheduledDate: string;
  amount: string;
  status: OccurrenceStatus;
  generatedTransactionId?: string | null;
  generatedTransferGroupId?: string | null;
  executedAt?: string | null;
  errorMessage?: string | null;
  retryCount: number;
}

export interface SubscriptionItem {
  id: string;
  name: string;
  merchantName: string;
  amount: string;
  monthlyEquivalent: string;
  annualEquivalent: string;
  currency: Currency;
  billingFrequency: RecurrenceFrequency;
  interval: number;
  nextBillingDate?: string | null;
  accountId: string;
  accountName?: string;
  categoryId: string;
  categoryName?: string;
  startDate: string;
  endDate?: string | null;
  cancellationDate?: string | null;
  status: SubscriptionStatus;
  notes?: string;
  recurringTransactionId: string;
  executionMode?: RecurrenceExecutionMode;
  createdAt: string;
  updatedAt: string;
}

export interface SubscriptionAnalyticsData {
  isEstimate: true;
  currency: Currency;
  activeCount: number;
  pausedCount: number;
  cancelledCount: number;
  monthlyRecurringTotal: string;
  annualRecurringTotal: string;
  byCategory: Array<{
    categoryId: string;
    categoryName: string;
    monthlyEquivalent: string;
    annualEquivalent: string;
    count: number;
  }>;
  byMerchant: Array<{
    merchantName: string;
    monthlyEquivalent: string;
    annualEquivalent: string;
    count: number;
  }>;
  upcomingRenewals: Array<{
    subscriptionId: string;
    name: string;
    merchantName: string;
    amount: string;
    currency: Currency;
    renewalDate: string;
    daysUntilRenewal: number;
  }>;
}

export interface DashboardRecurringSummary {
  isEstimate: true;
  currency: Currency;
  activeRecurringCount: number;
  activeSubscriptionCount: number;
  monthlyRecurringCommitments: string;
  upcomingExpenses30Days: string;
  upcomingIncome30Days: string;
  dueForConfirmationCount: number;
  nextUpcomingPayment?: {
    id: string;
    name: string;
    amount: string;
    currency: Currency;
    scheduledDate: string;
    type: TransactionType;
  } | null;
}

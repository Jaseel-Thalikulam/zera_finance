/**
 * WealthOS - Loans, EMIs & Liability Management Types
 * Client-safe interfaces shared across LoanService, API routes, and UI components.
 */

import {
  Currency,
  InterestCalculationMethod,
  LoanInstallmentStatus,
  LoanPaymentType,
  LoanRepaymentStatus,
  LoanStatus,
  LoanType,
  PrepaymentStrategy,
  RecurrenceFrequency,
} from './enums';

export interface LoanItem {
  id: string;
  name: string;
  lenderName: string;
  loanType: LoanType;
  originalPrincipal: string;
  outstandingPrincipal: string;
  principalRepaid: string;
  repaymentProgressPercentage: number;
  currency: Currency;
  annualInterestRate: string;
  interestMethod: InterestCalculationMethod;
  startDate: string;
  firstPaymentDate: string;
  maturityDate: string;
  nextDueDate?: string | null;
  tenureInstallments: number;
  remainingInstallments: number;
  emiAmount: string;
  paymentFrequency: RecurrenceFrequency;
  paymentAccountId: string;
  paymentAccountName?: string;
  interestCategoryId?: string | null;
  recurringTransactionId?: string | null;
  status: LoanStatus;
  notes?: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface LoanInstallmentItem {
  id: string;
  loanId: string;
  installmentNumber: number;
  dueDate: string;
  openingPrincipal: string;
  emiAmount: string;
  principalComponent: string;
  interestComponent: string;
  closingPrincipal: string;
  paidAmount: string;
  paidPrincipal: string;
  paidInterest: string;
  status: LoanInstallmentStatus;
  actualPaymentDate?: string | null;
  linkedRepaymentId?: string | null;
}

export interface LoanRepaymentItem {
  id: string;
  loanId: string;
  installmentId?: string | null;
  paymentAccountId: string;
  paymentAccountName?: string;
  paymentType: LoanPaymentType;
  totalAmount: string;
  principalComponent: string;
  interestComponent: string;
  lateFeeComponent: string;
  paymentDate: string;
  prepaymentStrategy?: PrepaymentStrategy | null;
  estimatedInterestSaved?: string | null;
  principalTransactionId?: string | null;
  interestTransactionId?: string | null;
  lateFeeTransactionId?: string | null;
  status: LoanRepaymentStatus;
  notes?: string;
  createdAt: string;
}

export interface LoanDetailSummary {
  loan: LoanItem;
  totalInterestPaid: string;
  totalLateFeesPaid: string;
  totalAmountPaid: string;
  totalRemainingScheduledInterest: string;
  estimatedInterestSaved: string;
  overdueAmount: string;
  overdueInstallmentCount: number;
  installments: LoanInstallmentItem[];
  repayments: LoanRepaymentItem[];
}

export interface LoanPortfolioAnalytics {
  currency: Currency;
  activeLoanCount: number;
  paidOffLoanCount: number;
  overdueLoanCount: number;
  totalOriginalPrincipal: string;
  totalOutstandingPrincipal: string;
  totalPrincipalRepaid: string;
  totalInterestPaid: string;
  totalMonthlyEmiCommitments: string;
  totalRemainingScheduledInterest: string;
  overdueEmiAmount: string;
  nextEmiDueDate?: string | null;
  upcomingEmis: Array<{
    loanId: string;
    loanName: string;
    lenderName: string;
    installmentNumber: number;
    dueDate: string;
    emiAmount: string;
    currency: Currency;
    status: LoanInstallmentStatus;
  }>;
}

export interface DashboardLiabilitySummary {
  currency: Currency;
  totalOutstandingLoanPrincipal: string;
  monthlyEmiCommitments: string;
  upcomingEmiCount30Days: number;
  upcomingEmiTotal30Days: string;
  overdueLoanInstallmentCount: number;
  overdueLoanAmount: string;
  creditCardOutstanding: string;
  creditCardLimitTotal: string;
  creditCardUtilizationPercentage: number;
  totalLiabilities: string;
}

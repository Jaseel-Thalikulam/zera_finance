/**
 * WealthOS - Read-Only Loan, EMI & Liability Intelligence AI Tools
 * Reuses LoanService and FinancialPlanningService.simulateDebtPayoff (never mutates loans).
 */

import { z } from 'zod';
import { AccountType, Currency, PrepaymentStrategy } from '@/types/enums';
import { LoanService } from '@/services/loan-service';
import { BalanceService } from '@/services/balance-service';
import { FinancialPlanningService } from '@/services/financial-planning-service';
import { MoneyUtil } from '@/lib/utils/money';
import { sanitizeUntrustedText } from '../prompts/system-prompt';
import { AIToolRegistry } from './tool-registry';
import { buildEvidence, createEvidenceOutputSchema } from './evidence';

export function registerLoanTools(registry: AIToolRegistry): void {
  // 1. get_loan_details
  registry.register({
    name: 'get_loan_details',
    description:
      'Get active and paid-off loan details including outstanding principal, EMI, interest rate, remaining tenure, and repayment progress.',
    inputSchema: z.object({}),
    outputSchema: createEvidenceOutputSchema(
      z.object({
        activeLoanCount: z.number(),
        totalOutstandingPrincipal: z.string(),
        totalMonthlyEmiCommitments: z.string(),
        loans: z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            lenderName: z.string(),
            outstandingPrincipal: z.string(),
            emiAmount: z.string(),
            annualInterestRate: z.string(),
            remainingInstallments: z.number(),
            repaymentProgressPercentage: z.number(),
            status: z.string(),
          })
        ),
      })
    ),
    parametersJsonSchema: { type: 'object', properties: {}, additionalProperties: false },
    isReadOnly: true,
    requiredPermission: 'READ_FINANCIALS',
    requiresAudit: false,
    execute: async (userId) => {
      const res = await LoanService.listLoansAndAnalytics(userId, Currency.INR, true);
      return buildEvidence({
        data: {
          activeLoanCount: res.analytics.activeLoanCount,
          totalOutstandingPrincipal: res.analytics.totalOutstandingPrincipal,
          totalMonthlyEmiCommitments: res.analytics.totalMonthlyEmiCommitments,
          loans: res.loans.slice(0, 15).map((l) => ({
            id: l.id,
            name: sanitizeUntrustedText(l.name, 80),
            lenderName: sanitizeUntrustedText(l.lenderName, 60),
            outstandingPrincipal: l.outstandingPrincipal,
            emiAmount: l.emiAmount,
            annualInterestRate: l.annualInterestRate,
            remainingInstallments: l.remainingInstallments,
            repaymentProgressPercentage: l.repaymentProgressPercentage,
            status: l.status,
          })),
        },
        currency: res.analytics.currency,
        period: 'Current',
        source: 'ACTUAL_RECORDS',
        calculation: 'LoanService.listLoansAndAnalytics; principal repayments are never classified as expenses.',
        missingData: res.loans.length === 0 ? ['No loans recorded.'] : [],
      });
    },
  });

  // 2. analyze_loan_payoff
  registry.register({
    name: 'analyze_loan_payoff',
    description:
      'Simulate a read-only loan payoff strategy with extra monthly principal or a one-time prepayment.',
    inputSchema: z.object({
      loanId: z.string().regex(/^[0-9a-fA-F]{24}$/),
      extraMonthlyPrincipal: z.union([z.string(), z.number()]).optional().default('0').transform((v) => String(v)),
      oneTimePrepayment: z.union([z.string(), z.number()]).optional().default('0').transform((v) => String(v)),
      strategy: z.nativeEnum(PrepaymentStrategy).optional().default(PrepaymentStrategy.REDUCE_TENURE),
    }),
    outputSchema: createEvidenceOutputSchema(
      z.object({
        loanName: z.string(),
        strategy: z.string(),
        currentEmi: z.string(),
        revisedEmi: z.string(),
        interestSavings: z.string(),
        monthsSaved: z.number(),
        originalClosureDate: z.string(),
        revisedClosureDate: z.string(),
      })
    ),
    parametersJsonSchema: {
      type: 'object',
      required: ['loanId'],
      properties: {
        loanId: { type: 'string' },
        extraMonthlyPrincipal: { type: 'string' },
        oneTimePrepayment: { type: 'string' },
        strategy: { type: 'string', enum: Object.values(PrepaymentStrategy) },
      },
    },
    isReadOnly: true,
    requiredPermission: 'READ_FINANCIALS',
    requiresAudit: false,
    execute: async (userId, input) => {
      const sim = await FinancialPlanningService.simulateDebtPayoff(userId, {
        loanId: input.loanId,
        extraMonthlyPrincipal: input.extraMonthlyPrincipal,
        oneTimePrepayment: input.oneTimePrepayment,
        strategy: input.strategy,
      });

      return buildEvidence({
        data: {
          loanName: sanitizeUntrustedText(sim.loanName, 80),
          strategy: sim.strategy,
          currentEmi: sim.currentEmi,
          revisedEmi: sim.revisedEmi,
          interestSavings: sim.interestSavings,
          monthsSaved: sim.monthsSaved,
          originalClosureDate: sim.originalClosureDate.slice(0, 10),
          revisedClosureDate: sim.revisedClosureDate.slice(0, 10),
        },
        currency: sim.currency,
        period: 'Remaining Tenure Simulation',
        source: 'USER_ASSUMPTION_AND_PROJECTION',
        calculation: 'Read-only LoanCalculator schedule simulation via FinancialPlanningService.simulateDebtPayoff.',
        assumptions: sim.assumptions,
      });
    },
  });

  // 3. compare_loan_prepayment_scenarios
  registry.register({
    name: 'compare_loan_prepayment_scenarios',
    description:
      'Compare REDUCE_TENURE vs REDUCE_EMI prepayment outcomes side-by-side for a specific loan.',
    inputSchema: z.object({
      loanId: z.string().regex(/^[0-9a-fA-F]{24}$/),
      oneTimePrepayment: z.union([z.string(), z.number()]).transform((v) => String(v)),
    }),
    outputSchema: createEvidenceOutputSchema(
      z.object({
        loanName: z.string(),
        reduceTenure: z.object({
          revisedEmi: z.string(),
          interestSavings: z.string(),
          monthsSaved: z.number(),
        }),
        reduceEmi: z.object({
          revisedEmi: z.string(),
          interestSavings: z.string(),
          monthsSaved: z.number(),
        }),
      })
    ),
    parametersJsonSchema: {
      type: 'object',
      required: ['loanId', 'oneTimePrepayment'],
      properties: {
        loanId: { type: 'string' },
        oneTimePrepayment: { type: 'string' },
      },
    },
    isReadOnly: true,
    requiredPermission: 'READ_FINANCIALS',
    requiresAudit: false,
    execute: async (userId, input) => {
      const [tenureSim, emiSim] = await Promise.all([
        FinancialPlanningService.simulateDebtPayoff(userId, {
          loanId: input.loanId,
          oneTimePrepayment: input.oneTimePrepayment,
          extraMonthlyPrincipal: '0',
          strategy: PrepaymentStrategy.REDUCE_TENURE,
        }),
        FinancialPlanningService.simulateDebtPayoff(userId, {
          loanId: input.loanId,
          oneTimePrepayment: input.oneTimePrepayment,
          extraMonthlyPrincipal: '0',
          strategy: PrepaymentStrategy.REDUCE_EMI,
        }),
      ]);

      return buildEvidence({
        data: {
          loanName: sanitizeUntrustedText(tenureSim.loanName, 80),
          reduceTenure: {
            revisedEmi: tenureSim.revisedEmi,
            interestSavings: tenureSim.interestSavings,
            monthsSaved: tenureSim.monthsSaved,
          },
          reduceEmi: {
            revisedEmi: emiSim.revisedEmi,
            interestSavings: emiSim.interestSavings,
            monthsSaved: emiSim.monthsSaved,
          },
        },
        currency: tenureSim.currency,
        period: 'Prepayment Strategy Comparison',
        source: 'USER_ASSUMPTION_AND_PROJECTION',
        calculation: 'Side-by-side read-only simulation using LoanCalculator.',
      });
    },
  });

  // 4. get_credit_card_utilization
  registry.register({
    name: 'get_credit_card_utilization',
    description:
      'Get credit card outstanding balances, total credit limits, and credit utilization percentage.',
    inputSchema: z.object({
      currency: z.nativeEnum(Currency).optional().default(Currency.INR),
    }),
    outputSchema: createEvidenceOutputSchema(
      z.object({
        creditCardOutstanding: z.string(),
        creditCardLimitTotal: z.string(),
        creditCardUtilizationPercentage: z.number(),
        cards: z.array(
          z.object({
            name: z.string(),
            outstanding: z.string(),
          })
        ),
      })
    ),
    parametersJsonSchema: {
      type: 'object',
      properties: { currency: { type: 'string', enum: Object.values(Currency) } },
    },
    isReadOnly: true,
    requiredPermission: 'READ_FINANCIALS',
    requiresAudit: false,
    execute: async (userId, input) => {
      const [liability, accountsRes] = await Promise.all([
        LoanService.getDashboardLiabilitySummary(userId, input.currency),
        BalanceService.getUserAccountsWithBalances(userId, { includeArchived: false }),
      ]);

      const cards = accountsRes.accounts
        .filter((a) => a.currency === input.currency && a.accountType === AccountType.CREDIT_CARD)
        .map((a) => ({
          name: sanitizeUntrustedText(a.name, 60),
          outstanding: MoneyUtil.toDecimal(a.currentBalance).toFixed(2),
        }));

      return buildEvidence({
        data: {
          creditCardOutstanding: liability.creditCardOutstanding,
          creditCardLimitTotal: liability.creditCardLimitTotal,
          creditCardUtilizationPercentage: liability.creditCardUtilizationPercentage,
          cards,
        },
        currency: input.currency,
        period: 'Current',
        source: 'ACTUAL_RECORDS',
        calculation: 'utilization = (creditCardOutstanding / creditCardLimitTotal) * 100.',
        missingData: cards.length === 0 ? ['No credit card accounts configured.'] : [],
      });
    },
  });
}

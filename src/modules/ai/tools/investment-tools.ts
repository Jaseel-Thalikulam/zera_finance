/**
 * WealthOS - Read-Only Investment & Asset Allocation Intelligence AI Tools
 * Reuses InvestmentService; clearly distinguishes recorded valuations from stale/missing prices.
 */

import { z } from 'zod';
import { Currency } from '@/types/enums';
import { InvestmentService } from '@/services/investment-service';
import { sanitizeUntrustedText } from '../prompts/system-prompt';
import { AIToolRegistry } from './tool-registry';
import { buildEvidence, createEvidenceOutputSchema } from './evidence';

export function registerInvestmentTools(registry: AIToolRegistry): void {
  // 1. get_investment_portfolio
  registry.register({
    name: 'get_investment_portfolio',
    description:
      'Get active investment holdings, total cost basis, current market valuation, and unrealized gains/losses.',
    inputSchema: z.object({
      currency: z.nativeEnum(Currency).optional().default(Currency.INR),
    }),
    outputSchema: createEvidenceOutputSchema(
      z.object({
        totalCostBasis: z.string(),
        totalCurrentValue: z.string(),
        totalUnrealizedGainLoss: z.string(),
        totalUnrealizedReturnPercentage: z.number(),
        holdings: z.array(
          z.object({
            id: z.string(),
            investmentName: z.string(),
            assetClass: z.string(),
            quantity: z.string(),
            totalCostBasis: z.string(),
            currentValue: z.string(),
            unrealizedGainLoss: z.string(),
            lastValuationDate: z.string().nullable(),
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
      const res = await InvestmentService.getPortfolioAndHoldings(userId, input.currency, false);
      const missingVals = res.holdings
        .filter((h) => !h.lastValuationDate)
        .map((h) => sanitizeUntrustedText(h.investmentName, 60));

      return buildEvidence({
        data: {
          totalCostBasis: res.analytics.totalInvestedCostBasis,
          totalCurrentValue: res.analytics.totalCurrentValue,
          totalUnrealizedGainLoss: res.analytics.totalUnrealizedGainLoss,
          totalUnrealizedReturnPercentage: res.analytics.totalUnrealizedReturnPercentage,
          holdings: res.holdings.slice(0, 15).map((h) => ({
            id: h.id,
            investmentName: sanitizeUntrustedText(h.investmentName, 80),
            assetClass: h.assetClass,
            quantity: h.quantity,
            totalCostBasis: h.totalCostBasis,
            currentValue: h.currentValue,
            unrealizedGainLoss: h.unrealizedGainLoss,
            lastValuationDate: h.lastValuationDate ? h.lastValuationDate.slice(0, 10) : null,
          })),
        },
        currency: res.analytics.currency,
        period: 'Current',
        source: 'ACTUAL_RECORDS',
        calculation: 'InvestmentService.getPortfolioAndHoldings using recorded FIFO/Weighted-Average cost basis and latest recorded valuations.',
        warnings:
          missingVals.length > 0
            ? [`Holdings without explicit valuation updates rely on recorded acquisition/unit price: ${missingVals.join(', ')}.`]
            : [],
        missingData: res.holdings.length === 0 ? ['No active investment holdings recorded.'] : [],
      });
    },
  });

  // 2. analyze_asset_allocation
  registry.register({
    name: 'analyze_asset_allocation',
    description: 'Get investment portfolio allocation breakdown by asset class and concentration.',
    inputSchema: z.object({
      currency: z.nativeEnum(Currency).optional().default(Currency.INR),
    }),
    outputSchema: createEvidenceOutputSchema(
      z.object({
        totalCurrentValue: z.string(),
        allocations: z.array(
          z.object({
            assetClass: z.string(),
            marketValue: z.string(),
            costBasis: z.string(),
            percentage: z.number(),
            holdingCount: z.number(),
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
      const res = await InvestmentService.getPortfolioAndHoldings(userId, input.currency, false);
      return buildEvidence({
        data: {
          totalCurrentValue: res.analytics.totalCurrentValue,
          allocations: res.analytics.allocations.map((a) => ({
            assetClass: a.assetClass,
            marketValue: a.marketValue,
            costBasis: a.costBasis,
            percentage: a.percentage,
            holdingCount: a.holdingCount,
          })),
        },
        currency: res.analytics.currency,
        period: 'Current',
        source: 'DETERMINISTIC_CALCULATION',
        calculation: 'allocationPercentage = (assetClassMarketValue / totalCurrentValue) * 100.',
        missingData:
          res.analytics.allocations.length === 0 && res.holdings.length === 0
            ? ['No active holdings.']
            : [],
      });
    },
  });

  // 3. get_investment_performance
  registry.register({
    name: 'get_investment_performance',
    description:
      'Get realized gains, unrealized gains, dividend/interest income, and total portfolio return.',
    inputSchema: z.object({
      currency: z.nativeEnum(Currency).optional().default(Currency.INR),
    }),
    outputSchema: createEvidenceOutputSchema(
      z.object({
        totalInvestedCostBasis: z.string(),
        totalCurrentValue: z.string(),
        totalUnrealizedGainLoss: z.string(),
        totalRealizedGainLoss: z.string(),
        totalInvestmentIncome: z.string(),
        totalInvestmentReturn: z.string(),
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
      const res = await InvestmentService.getPortfolioAndHoldings(userId, input.currency, false);
      return buildEvidence({
        data: {
          totalInvestedCostBasis: res.analytics.totalInvestedCostBasis,
          totalCurrentValue: res.analytics.totalCurrentValue,
          totalUnrealizedGainLoss: res.analytics.totalUnrealizedGainLoss,
          totalRealizedGainLoss: res.analytics.totalRealizedGainLoss,
          totalInvestmentIncome: res.analytics.totalInvestmentIncome,
          totalInvestmentReturn: res.analytics.totalInvestmentReturn,
        },
        currency: res.analytics.currency,
        period: 'Inception to Date',
        source: 'DETERMINISTIC_CALCULATION',
        calculation: 'totalReturn = realizedGainLoss + unrealizedGainLoss + dividendAndInterestIncome.',
        assumptions: ['Market valuations reflect user-recorded prices; no external market prices are fabricated.'],
      });
    },
  });

  // 4. get_investment_valuation_history
  registry.register({
    name: 'get_investment_valuation_history',
    description: 'Get recorded price valuation history for a specific investment holding ID.',
    inputSchema: z.object({
      holdingId: z.string().regex(/^[0-9a-fA-F]{24}$/),
    }),
    outputSchema: createEvidenceOutputSchema(
      z.object({
        investmentName: z.string(),
        currentPrice: z.string(),
        valuations: z.array(
          z.object({
            valuationDate: z.string(),
            unitPrice: z.string(),
            totalValue: z.string(),
          })
        ),
      })
    ),
    parametersJsonSchema: {
      type: 'object',
      required: ['holdingId'],
      properties: { holdingId: { type: 'string' } },
    },
    isReadOnly: true,
    requiredPermission: 'READ_FINANCIALS',
    requiresAudit: false,
    execute: async (userId, input) => {
      const detail = await InvestmentService.getHoldingDetail(userId, input.holdingId);
      return buildEvidence({
        data: {
          investmentName: sanitizeUntrustedText(detail.holding.investmentName, 80),
          currentPrice: detail.holding.currentPrice,
          valuations: detail.valuations.slice(0, 20).map((v) => ({
            valuationDate: v.valuationDate.slice(0, 10),
            unitPrice: v.unitPrice,
            totalValue: v.marketValue,
          })),
        },
        currency: detail.holding.currency,
        period: 'Recorded Valuation History',
        source: 'ACTUAL_RECORDS',
        calculation: 'InvestmentService.getHoldingDetail ordered by valuationDate descending.',
        missingData: detail.valuations.length === 0 ? ['No historical valuation entries recorded.'] : [],
      });
    },
  });
}

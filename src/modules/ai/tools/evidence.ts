/**
 * WealthOS - Structured Evidence Envelope for AI Tools
 * Standardizes data, currency, period, source provenance, calculation rules,
 * assumptions, warnings, and missingData across all read-only AI tools.
 */

import { z } from 'zod';

export function createEvidenceOutputSchema<T extends z.ZodTypeAny>(dataSchema: T) {
  return z.object({
    data: dataSchema,
    currency: z.string(),
    period: z.string(),
    source: z.enum([
      'ACTUAL_RECORDS',
      'DETERMINISTIC_CALCULATION',
      'USER_ASSUMPTION_AND_PROJECTION',
      'MIXED_ACTUAL_AND_ESTIMATE',
    ]),
    calculation: z.string(),
    assumptions: z.array(z.string()),
    warnings: z.array(z.string()),
    missingData: z.array(z.string()),
  });
}

export interface ToolEvidence<TData> {
  data: TData;
  currency: string;
  period: string;
  source:
    | 'ACTUAL_RECORDS'
    | 'DETERMINISTIC_CALCULATION'
    | 'USER_ASSUMPTION_AND_PROJECTION'
    | 'MIXED_ACTUAL_AND_ESTIMATE';
  calculation: string;
  assumptions: string[];
  warnings: string[];
  missingData: string[];
}

export function buildEvidence<TData>(params: {
  data: TData;
  currency: string;
  period?: string;
  source: ToolEvidence<TData>['source'];
  calculation: string;
  assumptions?: string[];
  warnings?: string[];
  missingData?: string[];
}): ToolEvidence<TData> {
  return {
    data: params.data,
    currency: params.currency,
    period: params.period ?? 'Current',
    source: params.source,
    calculation: params.calculation,
    assumptions: params.assumptions ?? [],
    warnings: params.warnings ?? [],
    missingData: params.missingData ?? [],
  };
}

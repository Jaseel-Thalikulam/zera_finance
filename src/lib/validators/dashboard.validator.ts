/**
 * WealthOS - Dashboard & Analytics Validators
 * Zod validation schemas for dashboard overview and financial reporting queries.
 */

import { z } from 'zod';

export enum DashboardPeriod {
  CURRENT_MONTH = 'current-month',
  PREVIOUS_MONTH = 'previous-month',
  LAST_3_MONTHS = 'last-3-months',
  LAST_6_MONTHS = 'last-6-months',
  LAST_12_MONTHS = 'last-12-months',
  CUSTOM = 'custom',
}

export const DashboardOverviewQuerySchema = z
  .object({
    period: z.nativeEnum(DashboardPeriod).optional().default(DashboardPeriod.CURRENT_MONTH),
    startDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid start date format (YYYY-MM-DD)')
      .optional(),
    endDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid end date format (YYYY-MM-DD)')
      .optional(),
    categoryView: z.enum(['monthly', 'yearly']).optional().default('monthly'),
    trendMonths: z.coerce.number().int().min(3).max(24).optional().default(6),
  })
  .refine(
    (data) => {
      if (data.period === DashboardPeriod.CUSTOM) {
        if (!data.startDate || !data.endDate) return false;
        return new Date(data.startDate) <= new Date(data.endDate);
      }
      return true;
    },
    {
      message: 'Both startDate and endDate are required and startDate must be <= endDate when period is custom',
      path: ['startDate'],
    }
  );

export type DashboardOverviewQueryInput = z.input<typeof DashboardOverviewQuerySchema>;
export type DashboardOverviewQueryOutput = z.infer<typeof DashboardOverviewQuerySchema>;

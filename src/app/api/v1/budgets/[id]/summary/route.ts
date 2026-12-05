/**
 * WealthOS - Budget Summary & Projections API Route
 * GET /api/v1/budgets/[id]/summary
 */

import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { BudgetService } from '@/services/budget-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id } = await context.params;
    await connectToDatabase();

    const summary = await BudgetService.getBudgetSummary(user._id, id);
    return ApiResponseHandler.success({ summary });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

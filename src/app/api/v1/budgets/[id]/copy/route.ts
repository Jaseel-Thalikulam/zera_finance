/**
 * WealthOS - Copy Budget API Route
 * POST /api/v1/budgets/[id]/copy
 */

import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { BudgetService } from '@/services/budget-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id } = await context.params;
    const body = await request.json();
    await connectToDatabase();

    const ipAddress = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const userAgent = request.headers.get('user-agent') || 'unknown';

    const copied = await BudgetService.copyBudget(user._id, id, body, { ipAddress, userAgent });
    const summary = await BudgetService.getBudgetSummary(user._id, copied._id.toString());

    return ApiResponseHandler.created({ budget: summary });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

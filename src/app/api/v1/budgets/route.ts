/**
 * WealthOS - Budgets Collection API Route
 * GET  /api/v1/budgets - List authenticated user's budgets (active & historical)
 * POST /api/v1/budgets - Create a new monthly budget with category allocations
 */

import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { BudgetService } from '@/services/budget-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { BudgetStatus, Currency } from '@/types/enums';

export async function GET(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();

    const searchParams = request.nextUrl.searchParams;
    const statusParam = searchParams.get('status') as BudgetStatus | null;
    const yearParam = searchParams.get('year');
    const monthParam = searchParams.get('month');
    const currencyParam = searchParams.get('currency') as Currency | null;
    const pageParam = searchParams.get('page');
    const limitParam = searchParams.get('limit');

    const result = await BudgetService.listBudgets(user._id, {
      ...(statusParam ? { status: statusParam } : {}),
      ...(yearParam ? { year: Number(yearParam) } : {}),
      ...(monthParam ? { month: Number(monthParam) } : {}),
      ...(currencyParam ? { currency: currencyParam } : {}),
      ...(pageParam ? { page: Number(pageParam) } : {}),
      ...(limitParam ? { limit: Number(limitParam) } : {}),
    });

    return ApiResponseHandler.success(
      { budgets: result.budgets },
      undefined,
      {
        page: result.page,
        limit: result.limit,
        total: result.total,
        totalPages: result.totalPages,
      }
    );
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    const body = await request.json();
    await connectToDatabase();

    const ipAddress = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const userAgent = request.headers.get('user-agent') || 'unknown';

    const created = await BudgetService.createBudget(user._id, body, { ipAddress, userAgent });
    const summary = await BudgetService.getBudgetSummary(user._id, created._id.toString());

    return ApiResponseHandler.created({ budget: summary });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

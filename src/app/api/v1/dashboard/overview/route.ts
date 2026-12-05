/**
 * WealthOS - Dashboard Overview API Route
 * GET /api/v1/dashboard/overview - Complete financial overview, cash flow trends, category breakdown, and accounts
 */

import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { DashboardOverviewQuerySchema } from '@/lib/validators';
import { DashboardService } from '@/services/dashboard-service';

export async function GET(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();

    const searchParams = request.nextUrl.searchParams;
    const rawQuery = {
      period: searchParams.get('period') || undefined,
      startDate: searchParams.get('startDate') || undefined,
      endDate: searchParams.get('endDate') || undefined,
      categoryView: searchParams.get('categoryView') || undefined,
      trendMonths: searchParams.get('trendMonths') || undefined,
    };

    const validatedQuery = DashboardOverviewQuerySchema.parse(rawQuery);

    const overview = await DashboardService.getDashboardOverview(user._id, validatedQuery);

    return ApiResponseHandler.success(overview);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

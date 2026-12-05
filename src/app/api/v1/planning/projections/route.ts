import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { GoalPlanningService } from '@/services/goal-planning-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';

export async function GET(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();

    const sp = request.nextUrl.searchParams;
    const data = await GoalPlanningService.generateWealthProjections(user._id, {
      ...(sp.get('horizonYears') ? { horizonYears: Number(sp.get('horizonYears')) } : {}),
      ...(sp.get('monthlySavingsOverride')
        ? { monthlySavingsOverride: sp.get('monthlySavingsOverride')! }
        : {}),
      ...(sp.get('conservativeReturnRate')
        ? { conservativeReturnRate: sp.get('conservativeReturnRate')! }
        : {}),
      ...(sp.get('moderateReturnRate')
        ? { moderateReturnRate: sp.get('moderateReturnRate')! }
        : {}),
      ...(sp.get('optimisticReturnRate')
        ? { optimisticReturnRate: sp.get('optimisticReturnRate')! }
        : {}),
      ...(sp.get('inflationRate') ? { inflationRate: sp.get('inflationRate')! } : {}),
      ...(sp.get('annualExpensesOverride')
        ? { annualExpensesOverride: sp.get('annualExpensesOverride')! }
        : {}),
      ...(sp.get('safeWithdrawalRate')
        ? { safeWithdrawalRate: sp.get('safeWithdrawalRate')! }
        : {}),
    });

    return ApiResponseHandler.success(data);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    const body = await request.json();
    await connectToDatabase();

    const data = await GoalPlanningService.generateWealthProjections(user._id, body);
    return ApiResponseHandler.success(data);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

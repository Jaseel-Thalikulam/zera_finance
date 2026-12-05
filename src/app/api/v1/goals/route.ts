import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { GoalPlanningService } from '@/services/goal-planning-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { Currency } from '@/types/enums';

export async function GET(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();

    const includeArchived = request.nextUrl.searchParams.get('includeArchived') === 'true';
    const summary = await GoalPlanningService.listGoalsWithProgress(
      user._id,
      (user.currency as Currency) || Currency.INR,
      includeArchived
    );
    return ApiResponseHandler.success(summary);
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

    const created = await GoalPlanningService.createGoal(user._id, body, { ipAddress, userAgent });
    const summary = await GoalPlanningService.listGoalsWithProgress(
      user._id,
      (user.currency as Currency) || Currency.INR
    );
    const goal = summary.goals.find((g) => g.id === created._id.toString());
    return ApiResponseHandler.created({ goal });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

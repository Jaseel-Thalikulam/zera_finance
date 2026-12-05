import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { GoalPlanningService } from '@/services/goal-planning-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { Currency } from '@/types/enums';
import { ResponseMessages } from '@/lib/constants/messages';

interface RouteContext {
  params: Promise<{ id: string; contributionId: string }>;
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id, contributionId } = await context.params;
    await connectToDatabase();

    const ipAddress = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const userAgent = request.headers.get('user-agent') || 'unknown';

    const result = await GoalPlanningService.reverseContribution(
      user._id,
      id,
      contributionId,
      { ipAddress, userAgent }
    );
    const detail = await GoalPlanningService.getGoalDetail(
      user._id,
      id,
      (user.currency as Currency) || Currency.INR
    );

    return ApiResponseHandler.success({
      originalContribution: result.originalContribution,
      reversalContribution: result.reversalContribution,
      detail,
      message: ResponseMessages.GOAL_CONTRIBUTION_REVERSED,
    });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

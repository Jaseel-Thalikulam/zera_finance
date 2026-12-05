import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { GoalPlanningService } from '@/services/goal-planning-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { Currency } from '@/types/enums';
import { ResponseMessages } from '@/lib/constants/messages';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id } = await context.params;
    await connectToDatabase();

    const contributions = await GoalPlanningService.listGoalContributions(user._id, id);
    return ApiResponseHandler.success({ contributions });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id } = await context.params;
    const body = await request.json();
    await connectToDatabase();

    const ipAddress = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const userAgent = request.headers.get('user-agent') || 'unknown';

      const result = await GoalPlanningService.recordContribution(user._id, id, body, {
        ipAddress,
        userAgent,
      });
      const summary = await GoalPlanningService.listGoalsWithProgress(
        user._id,
        (user.currency as Currency) || Currency.INR
      );
      const goal = summary.goals.find((g) => g.id === id);

      if (result.idempotentReplay) {
        return ApiResponseHandler.success({
          contribution: result.contribution,
          goal,
          idempotentReplay: true,
          message: ResponseMessages.GOAL_CONTRIBUTION_RECORDED,
        });
      }

      return ApiResponseHandler.created({
        contribution: result.contribution,
        goal,
        idempotentReplay: false,
        message: ResponseMessages.GOAL_CONTRIBUTION_RECORDED,
      });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

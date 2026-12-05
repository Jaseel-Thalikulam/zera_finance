import { NextRequest } from 'next/server';
import mongoose from 'mongoose';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { GoalPlanningService } from '@/services/goal-planning-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { ValidationError } from '@/lib/errors/app-error';
import { Currency } from '@/types/enums';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id } = await context.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      throw new ValidationError('Invalid goal ID.');
    }
    await connectToDatabase();

    const detail = await GoalPlanningService.getGoalDetail(
      user._id,
      id,
      (user.currency as Currency) || Currency.INR
    );
    return ApiResponseHandler.success({ goal: detail.goal, detail });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id } = await context.params;
    const body = await request.json();
    await connectToDatabase();

    const ipAddress = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const userAgent = request.headers.get('user-agent') || 'unknown';

    await GoalPlanningService.updateGoal(user._id, id, body, { ipAddress, userAgent });
    const summary = await GoalPlanningService.listGoalsWithProgress(
      user._id,
      (user.currency as Currency) || Currency.INR,
      true
    );
    const goal = summary.goals.find((g) => g.id === id);
    return ApiResponseHandler.success({ goal });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id } = await context.params;
    await connectToDatabase();

    const ipAddress = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const userAgent = request.headers.get('user-agent') || 'unknown';

    const archived = await GoalPlanningService.archiveGoal(user._id, id, {
      ipAddress,
      userAgent,
    });
    return ApiResponseHandler.success({ id: archived._id.toString(), status: archived.status });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

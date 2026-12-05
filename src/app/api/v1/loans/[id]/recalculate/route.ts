import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { LoanService } from '@/services/loan-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(_request: NextRequest, context: RouteContext) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id } = await context.params;
    await connectToDatabase();

    const detail = await LoanService.recalculateSchedule(user._id, id);
    return ApiResponseHandler.success(detail);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

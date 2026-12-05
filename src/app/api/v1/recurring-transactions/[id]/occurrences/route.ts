import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { RecurringService } from '@/services/recurring-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id } = await context.params;
    await connectToDatabase();

    const detail = await RecurringService.getRecurringDetail(user._id, id);
    return ApiResponseHandler.success({ occurrences: detail.occurrences });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

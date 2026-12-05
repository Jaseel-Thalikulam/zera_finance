import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { FinancialPlanningService } from '@/services/financial-planning-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';

export async function POST(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    const body = await request.json().catch(() => ({}));
    await connectToDatabase();

    const capacity = await FinancialPlanningService.calculateSavingsCapacity(user._id, body);
    return ApiResponseHandler.success(capacity);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

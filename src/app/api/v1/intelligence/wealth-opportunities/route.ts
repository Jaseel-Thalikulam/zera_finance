import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { FinancialHealthService } from '@/services/financial-health-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';

export async function POST(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    const body = await request.json().catch(() => ({}));
    await connectToDatabase();

    const report = await FinancialHealthService.generateWealthOpportunities(user._id, body);
    return ApiResponseHandler.success(report);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

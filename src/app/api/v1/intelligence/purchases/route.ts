import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { PurchaseAffordabilityService } from '@/services/purchase-affordability-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';

export async function GET() {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();

    const scenarios = await PurchaseAffordabilityService.listScenarios(user._id);
    return ApiResponseHandler.success({ scenarios });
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

    const scenario = await PurchaseAffordabilityService.saveScenario(user._id, body, {
      ipAddress,
      userAgent,
    });
    return ApiResponseHandler.created({ scenario });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

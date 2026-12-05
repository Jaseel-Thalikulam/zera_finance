import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { PurchaseAffordabilityService } from '@/services/purchase-affordability-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';

export async function POST(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    const body = await request.json();
    await connectToDatabase();

    if (body && typeof body === 'object' && 'baseInput' in body) {
      const comparison = await PurchaseAffordabilityService.comparePurchaseScenarios(
        user._id,
        body
      );
      return ApiResponseHandler.success(comparison);
    }

    const analysis = await PurchaseAffordabilityService.analyzePurchase(user._id, body);
    return ApiResponseHandler.success(analysis);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

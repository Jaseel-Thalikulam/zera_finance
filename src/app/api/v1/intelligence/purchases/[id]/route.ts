import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { PurchaseAffordabilityService } from '@/services/purchase-affordability-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id } = await context.params;
    await connectToDatabase();

    const scenario = await PurchaseAffordabilityService.getScenarioById(user._id, id);
    const includeLive = request.nextUrl.searchParams.get('recalculate') === 'true';
    const liveEvaluation = includeLive
      ? await PurchaseAffordabilityService.analyzePurchase(user._id, scenario.inputAssumptions)
      : undefined;

    return ApiResponseHandler.success({ scenario, liveEvaluation });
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

    const scenario = await PurchaseAffordabilityService.updateScenario(user._id, id, body, {
      ipAddress,
      userAgent,
    });
    return ApiResponseHandler.success({ scenario });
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

    await PurchaseAffordabilityService.deleteScenario(user._id, id, {
      ipAddress,
      userAgent,
    });
    return ApiResponseHandler.success({ deleted: true });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

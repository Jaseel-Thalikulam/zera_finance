import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { SubscriptionService } from '@/services/subscription-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id } = await context.params;
    const body = await request.json();
    await connectToDatabase();

    const ipAddress = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const userAgent = request.headers.get('user-agent') || 'unknown';

    const subscription = await SubscriptionService.updateSubscription(user._id, id, body, {
      ipAddress,
      userAgent,
    });
    return ApiResponseHandler.success({ subscription });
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

    const cancelled = await SubscriptionService.cancelSubscription(user._id, id, {
      ipAddress,
      userAgent,
    });
    return ApiResponseHandler.success({ id: cancelled._id.toString(), status: cancelled.status });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

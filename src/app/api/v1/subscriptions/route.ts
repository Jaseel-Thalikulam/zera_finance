import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { SubscriptionService } from '@/services/subscription-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { Currency } from '@/types/enums';

export async function GET() {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();

    const result = await SubscriptionService.listAndAnalyze(
      user._id,
      (user.currency as Currency) || Currency.INR
    );
    return ApiResponseHandler.success(result);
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

    const subscription = await SubscriptionService.createSubscription(user._id, body, {
      ipAddress,
      userAgent,
    });
    return ApiResponseHandler.created({ subscription });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

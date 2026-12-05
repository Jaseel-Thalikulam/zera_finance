/**
 * WealthOS - Single Recurring Transaction API Route
 * GET    /api/v1/recurring-transactions/[id]
 * PATCH  /api/v1/recurring-transactions/[id]
 * DELETE /api/v1/recurring-transactions/[id]
 */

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
    return ApiResponseHandler.success(detail);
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

    await RecurringService.updateRecurring(user._id, id, body, { ipAddress, userAgent });
    const detail = await RecurringService.getRecurringDetail(user._id, id);
    return ApiResponseHandler.success(detail);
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

    const cancelled = await RecurringService.cancelRecurring(user._id, id, { ipAddress, userAgent });
    return ApiResponseHandler.success({ id: cancelled._id.toString(), status: cancelled.status });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

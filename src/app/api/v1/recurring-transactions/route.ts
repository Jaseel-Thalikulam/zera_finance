/**
 * WealthOS - Recurring Transactions Collection API Route
 * GET  /api/v1/recurring-transactions - List user's recurring rules & due occurrences
 * POST /api/v1/recurring-transactions - Create a recurring transaction rule
 */

import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { RecurringService } from '@/services/recurring-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';

export async function GET(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();

    const searchParams = request.nextUrl.searchParams;
    const status = searchParams.get('status');
    const type = searchParams.get('type');
    const executionMode = searchParams.get('executionMode');

    const result = await RecurringService.listRecurring(user._id, {
      ...(status ? { status } : {}),
      ...(type ? { type } : {}),
      ...(executionMode ? { executionMode } : {}),
    });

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

    const created = await RecurringService.createRecurring(user._id, body, { ipAddress, userAgent });
    const detail = await RecurringService.getRecurringDetail(user._id, created._id.toString());

    return ApiResponseHandler.created(detail);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

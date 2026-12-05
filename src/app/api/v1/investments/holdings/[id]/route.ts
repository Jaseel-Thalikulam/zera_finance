import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { InvestmentService } from '@/services/investment-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id } = await context.params;
    await connectToDatabase();

    const detail = await InvestmentService.getHoldingDetail(user._id, id);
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

    await InvestmentService.updateHolding(user._id, id, body, { ipAddress, userAgent });
    const detail = await InvestmentService.getHoldingDetail(user._id, id);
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

    const archived = await InvestmentService.archiveHolding(user._id, id, { ipAddress, userAgent });
    return ApiResponseHandler.success({ id: archived._id.toString(), status: archived.status });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

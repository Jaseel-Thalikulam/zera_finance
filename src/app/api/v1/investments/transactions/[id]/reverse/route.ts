import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { InvestmentService } from '@/services/investment-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id } = await context.params;
    await connectToDatabase();

    const ipAddress = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const userAgent = request.headers.get('user-agent') || 'unknown';

    const reversed = await InvestmentService.reverseTransaction(user._id, id, {
      ipAddress,
      userAgent,
    });
    const detail = await InvestmentService.getHoldingDetail(
      user._id,
      reversed.holdingId.toString()
    );
    return ApiResponseHandler.success(detail);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

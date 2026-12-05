import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { LoanService } from '@/services/loan-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';

interface RouteContext {
  params: Promise<{ id: string; repaymentId: string }>;
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id, repaymentId } = await context.params;
    await connectToDatabase();

    const ipAddress = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const userAgent = request.headers.get('user-agent') || 'unknown';

    await LoanService.reverseRepayment(user._id, id, repaymentId, { ipAddress, userAgent });
    const detail = await LoanService.getLoanDetail(user._id, id);
    return ApiResponseHandler.success(detail);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

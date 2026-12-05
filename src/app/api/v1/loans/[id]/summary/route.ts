import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { LoanService } from '@/services/loan-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id } = await context.params;
    await connectToDatabase();

    const detail = await LoanService.getLoanDetail(user._id, id);
    return ApiResponseHandler.success({
      loan: detail.loan,
      totalInterestPaid: detail.totalInterestPaid,
      totalLateFeesPaid: detail.totalLateFeesPaid,
      totalAmountPaid: detail.totalAmountPaid,
      totalRemainingScheduledInterest: detail.totalRemainingScheduledInterest,
      estimatedInterestSaved: detail.estimatedInterestSaved,
      overdueAmount: detail.overdueAmount,
      overdueInstallmentCount: detail.overdueInstallmentCount,
    });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

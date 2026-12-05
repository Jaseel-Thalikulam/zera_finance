import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { InvestmentService } from '@/services/investment-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { Currency } from '@/types/enums';

export async function GET() {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();

    const data = await InvestmentService.getPortfolioAndHoldings(
      user._id,
      (user.currency as Currency) || Currency.INR
    );
    return ApiResponseHandler.success({ transactions: data.recentTransactions });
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

    const tx = await InvestmentService.recordTransaction(user._id, body, {
      ipAddress,
      userAgent,
    });
    const detail = await InvestmentService.getHoldingDetail(user._id, tx.holdingId.toString());
    return ApiResponseHandler.created({ transactionId: tx._id.toString(), ...detail });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

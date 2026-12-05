import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { InvestmentService } from '@/services/investment-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { Currency } from '@/types/enums';

export async function GET() {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();

    const { analytics } = await InvestmentService.getPortfolioAndHoldings(
      user._id,
      (user.currency as Currency) || Currency.INR
    );
    return ApiResponseHandler.success({
      currency: analytics.currency,
      performanceHistory: analytics.performanceHistory,
      topPerformers: analytics.topPerformers,
      underperformers: analytics.underperformers,
    });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

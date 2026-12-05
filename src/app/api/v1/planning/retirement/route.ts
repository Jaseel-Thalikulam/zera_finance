import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { FinancialPlanningService } from '@/services/financial-planning-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { Currency } from '@/types/enums';

export async function POST(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    const body = await request.json();

    const plan = FinancialPlanningService.calculateRetirementPlan({
      currency: (user.currency as Currency) || Currency.INR,
      ...body,
    });
    return ApiResponseHandler.success(plan);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

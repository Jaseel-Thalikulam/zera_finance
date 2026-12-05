/**
 * WealthOS - Loans Collection API Route
 * GET  /api/v1/loans - List user loans & portfolio analytics
 * POST /api/v1/loans - Create a loan and generate its amortization schedule
 */

import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { LoanService } from '@/services/loan-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { Currency } from '@/types/enums';

export async function GET(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();

    const includeArchived = request.nextUrl.searchParams.get('includeArchived') === 'true';
    const result = await LoanService.listLoansAndAnalytics(
      user._id,
      (user.currency as Currency) || Currency.INR,
      includeArchived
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

    const created = await LoanService.createLoan(user._id, body, { ipAddress, userAgent });
    const detail = await LoanService.getLoanDetail(user._id, created._id.toString());

    return ApiResponseHandler.created(detail);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

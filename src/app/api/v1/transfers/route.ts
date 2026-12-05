/**
 * WealthOS - Inter-Account Transfers API Route
 * POST /api/v1/transfers - Atomic double-entry transfer between two accounts
 */

import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { CreateTransferSchema } from '@/lib/validators';
import { TransactionService } from '@/services/transaction-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { HttpStatus } from '@/lib/constants/http-status';

export async function POST(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    const body = await request.json();
    const validated = CreateTransferSchema.parse(body);

    await connectToDatabase();

    const ip = request.headers.get('x-forwarded-for') || undefined;
    const userAgent = request.headers.get('user-agent') || undefined;

    const result = await TransactionService.createTransfer(user._id, validated, {
      ip,
      userAgent,
    });

    return ApiResponseHandler.success(result, HttpStatus.CREATED);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

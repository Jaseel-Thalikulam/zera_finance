/**
 * WealthOS - Single Transaction API Route
 * GET /api/v1/transactions/[id] - Get transaction detail
 * PATCH /api/v1/transactions/[id] - Update transaction
 * DELETE /api/v1/transactions/[id] - Delete transaction
 */

import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { UpdateTransactionSchema } from '@/lib/validators';
import { TransactionService } from '@/services/transaction-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id } = await context.params;
    await connectToDatabase();

    const transaction = await TransactionService.getTransactionById(user._id, id);
    return ApiResponseHandler.success(transaction);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id } = await context.params;
    const body = await request.json();
    const validated = UpdateTransactionSchema.parse(body);

    await connectToDatabase();

    const ip = request.headers.get('x-forwarded-for') || undefined;
    const userAgent = request.headers.get('user-agent') || undefined;

    const updated = await TransactionService.updateTransaction(user._id, id, validated, {
      ip,
      userAgent,
    });

    return ApiResponseHandler.success(updated);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id } = await context.params;
    await connectToDatabase();

    const ip = request.headers.get('x-forwarded-for') || undefined;
    const userAgent = request.headers.get('user-agent') || undefined;

    const result = await TransactionService.deleteTransaction(user._id, id, {
      ip,
      userAgent,
    });

    return ApiResponseHandler.success(result);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

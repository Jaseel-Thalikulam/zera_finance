/**
 * WealthOS - Transactions API Route
 * GET /api/v1/transactions - List transactions with filters, search, sorting, and summary metrics
 * POST /api/v1/transactions - Record income, expense, refund, or adjustment
 */

import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { CreateTransactionSchema, TransactionFilterSchema } from '@/lib/validators';
import { TransactionService } from '@/services/transaction-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { HttpStatus } from '@/lib/constants/http-status';

export async function GET(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();

    const searchParams = request.nextUrl.searchParams;
    const filterInput = {
      page: searchParams.get('page') || undefined,
      limit: searchParams.get('limit') || undefined,
      accountId: searchParams.get('accountId') || undefined,
      categoryId: searchParams.get('categoryId') || undefined,
      type: searchParams.get('type') || undefined,
      status: searchParams.get('status') || undefined,
      startDate: searchParams.get('startDate') || undefined,
      endDate: searchParams.get('endDate') || undefined,
      search: searchParams.get('search') || undefined,
      minAmount: searchParams.get('minAmount') || undefined,
      maxAmount: searchParams.get('maxAmount') || undefined,
      sortBy: searchParams.get('sortBy') || undefined,
      sortOrder: searchParams.get('sortOrder') || undefined,
    };

    const validatedFilters = TransactionFilterSchema.parse(filterInput);
    const result = await TransactionService.getTransactions(user._id, validatedFilters);

    return ApiResponseHandler.success(result);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    const body = await request.json();
    const validated = CreateTransactionSchema.parse(body);

    await connectToDatabase();

    const ip = request.headers.get('x-forwarded-for') || undefined;
    const userAgent = request.headers.get('user-agent') || undefined;

    const transaction = await TransactionService.createTransaction(user._id, validated, {
      ip,
      userAgent,
    });

    return ApiResponseHandler.success(transaction, HttpStatus.CREATED);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

/**
 * WealthOS - Single Import Batch Details API
 * GET /api/v1/imports/[id] - Fetch details of an import batch and its committed ledger transactions
 */

import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { ImportService } from '@/services/import-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();

    const { id } = await context.params;
    const result = await ImportService.getImportBatchById(user._id, id);

    return ApiResponseHandler.success(result);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

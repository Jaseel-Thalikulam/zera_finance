/**
 * WealthOS - Import Batch Cancellation API
 * POST /api/v1/imports/[id]/cancel - Cancel an uncommitted statement import and purge staged data
 */

import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { ImportService } from '@/services/import-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(_request: NextRequest, context: RouteContext) {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();

    const { id } = await context.params;
    const result = await ImportService.cancelImport(user._id, id);

    return ApiResponseHandler.success(result);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

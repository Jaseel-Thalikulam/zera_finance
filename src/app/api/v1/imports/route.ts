/**
 * WealthOS - Statement Import Batches API
 * GET /api/v1/imports - List user's past import batches with pagination
 */

import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { ImportService } from '@/services/import-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';

export async function GET(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();

    const searchParams = request.nextUrl.searchParams;
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10));
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') || '20', 10)));

    const result = await ImportService.getImportBatches(user._id, page, limit);

    return ApiResponseHandler.success(result);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

/**
 * WealthOS - Statement Preview API
 * POST /api/v1/imports/preview - Apply column mapping, normalize rows, and evaluate duplicate signals
 */

import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { PreviewImportSchema } from '@/lib/validators/import.validator';
import { ImportService } from '@/services/import-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';

export async function POST(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();

    const body = await request.json();
    const validated = PreviewImportSchema.parse(body);

    const preview = await ImportService.generatePreview(user._id, validated);

    return ApiResponseHandler.success(preview);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

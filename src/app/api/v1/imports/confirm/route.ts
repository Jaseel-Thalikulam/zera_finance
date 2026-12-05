/**
 * WealthOS - Statement Import Confirmation API
 * POST /api/v1/imports/confirm - Atomically commit approved statement rows into financial ledger
 */

import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { ConfirmImportSchema } from '@/lib/validators/import.validator';
import { ImportService } from '@/services/import-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';

export async function POST(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();

    const body = await request.json();
    const validated = ConfirmImportSchema.parse(body);

    const ip = request.headers.get('x-forwarded-for') || undefined;
    const userAgent = request.headers.get('user-agent') || undefined;

    const result = await ImportService.confirmImport(user._id, validated, { ip, userAgent });

    return ApiResponseHandler.success(result);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

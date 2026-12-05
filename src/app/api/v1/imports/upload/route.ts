/**
 * WealthOS - Statement Upload API
 * POST /api/v1/imports/upload - Upload statement file (CSV, XLSX, XLS), validate, stage batch, and suggest column mapping
 */

import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { ImportService } from '@/services/import-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { BadRequestError } from '@/lib/errors/app-error';

export async function POST(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();

    const formData = await request.formData();
    const file = formData.get('file');
    const accountId = formData.get('accountId');

    if (!accountId || typeof accountId !== 'string') {
      throw new BadRequestError('Account ID is required');
    }

    if (!file || !(file instanceof Blob)) {
      throw new BadRequestError('A valid statement file (CSV or XLSX) is required');
    }

    const fileName = (file as { name?: string }).name || 'statement.csv';
    const mimeType = file.type || undefined;

    // Convert file to buffer
    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const ip = request.headers.get('x-forwarded-for') || undefined;
    const userAgent = request.headers.get('user-agent') || undefined;

    const staged = await ImportService.stageUpload(
      user._id,
      accountId,
      buffer,
      fileName,
      mimeType,
      { ip, userAgent }
    );

    return ApiResponseHandler.created(staged);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

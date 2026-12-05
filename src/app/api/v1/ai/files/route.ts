import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { BadRequestError } from '@/lib/errors/app-error';
import { AIFileService } from '@/modules/ai/files/ai-file-service';

export async function GET(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();

    const conversationId = request.nextUrl.searchParams.get('conversationId') ?? undefined;
    const files = await AIFileService.listUserFiles(user._id, conversationId);
    return ApiResponseHandler.success({ files });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();

    const formData = await request.formData();
    const file = formData.get('file');
    const conversationId = formData.get('conversationId');

    if (!file || !(file instanceof Blob)) {
      throw new BadRequestError('A valid file attachment (PDF, CSV, XLSX, DOCX, or TXT) is required.');
    }

    const fileName = (file as { name?: string }).name || 'document.txt';
    const mimeType = file.type || undefined;
    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const uploaded = await AIFileService.uploadFile({
      userId: user._id,
      buffer,
      originalFileName: fileName,
      mimeType,
      conversationId: typeof conversationId === 'string' && conversationId ? conversationId : undefined,
    });

    return ApiResponseHandler.created({ file: uploaded });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

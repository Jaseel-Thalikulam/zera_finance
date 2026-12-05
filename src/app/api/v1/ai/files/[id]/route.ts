import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { AIFileService } from '@/modules/ai/files/ai-file-service';

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id } = await context.params;
    await connectToDatabase();

    await AIFileService.deleteFile(user._id, id);
    return ApiResponseHandler.success({ deleted: true });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { DocumentIndexingService } from '@/modules/ai/rag/document-indexing-service';

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id } = await context.params;
    await connectToDatabase();

    const indexStatus = await DocumentIndexingService.getIndexStatus(user._id, id);
    return ApiResponseHandler.success({ indexStatus });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

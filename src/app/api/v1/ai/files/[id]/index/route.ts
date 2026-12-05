import { NextRequest } from 'next/server';
import { z } from 'zod';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { BadRequestError } from '@/lib/errors/app-error';
import { AIProviderType } from '@/types/enums';
import { DocumentIndexingService } from '@/modules/ai/rag/document-indexing-service';

const IndexFileSchema = z.object({
  provider: z.nativeEnum(AIProviderType).optional(),
  model: z.string().trim().min(1).max(100).optional(),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id } = await context.params;
    await connectToDatabase();

    const rawBody = await request.json().catch(() => ({}));
    const parsed = IndexFileSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new BadRequestError(parsed.error.issues[0]?.message || 'Invalid index request.');
    }

    const indexStatus = await DocumentIndexingService.indexFile(user._id, id, {
      provider: parsed.data.provider,
      model: parsed.data.model,
      allowUnscannedForDev:
        process.env.NODE_ENV !== 'production' ||
        process.env.AI_FILE_ALLOW_UNSCANNED_UPLOADS === 'true',
    });

    return ApiResponseHandler.success({ indexStatus });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

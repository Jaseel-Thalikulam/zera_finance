import { NextRequest } from 'next/server';
import { z } from 'zod';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { BadRequestError } from '@/lib/errors/app-error';
import { AIFileFormat, AIProviderType } from '@/types/enums';
import { DocumentRetrievalService } from '@/modules/ai/rag/document-retrieval-service';

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

const SearchDocumentsSchema = z.object({
  query: z.string().trim().min(1).max(1000),
  fileIds: z.array(z.string().regex(objectIdRegex, 'Invalid fileId.')).max(10).optional(),
  conversationId: z.string().regex(objectIdRegex, 'Invalid conversationId.').optional(),
  documentType: z.nativeEnum(AIFileFormat).optional(),
  topK: z.coerce.number().int().min(1).max(12).optional(),
  provider: z.nativeEnum(AIProviderType).optional(),
  model: z.string().trim().min(1).max(100).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();

    const rawBody = await request.json().catch(() => null);
    const parsed = SearchDocumentsSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new BadRequestError(parsed.error.issues[0]?.message || 'Invalid search payload.');
    }

    const result = await DocumentRetrievalService.retrieveEvidence({
      userId: user._id,
      query: parsed.data.query,
      fileIds: parsed.data.fileIds,
      conversationId: parsed.data.conversationId,
      documentType: parsed.data.documentType,
      topK: parsed.data.topK,
      provider: parsed.data.provider,
      model: parsed.data.model,
    });

    return ApiResponseHandler.success({
      attachments: result.attachments,
      citations: result.citations,
      insufficientEvidence: result.insufficientEvidence,
      insufficientReason: result.insufficientReason,
    });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

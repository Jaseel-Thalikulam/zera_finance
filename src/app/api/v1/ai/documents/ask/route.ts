import { NextRequest } from 'next/server';
import { z } from 'zod';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { BadRequestError } from '@/lib/errors/app-error';
import { AIProviderType } from '@/types/enums';
import { AIOrchestratorService } from '@/services/ai-orchestrator-service';

const objectIdRegex = /^[0-9a-fA-F]{24}$/;

const AskDocumentsSchema = z.object({
  question: z.string().trim().min(1).max(4000),
  conversationId: z.string().regex(objectIdRegex, 'Invalid conversationId.').optional(),
  fileIds: z.array(z.string().regex(objectIdRegex, 'Invalid fileId.')).max(5).optional(),
  provider: z.nativeEnum(AIProviderType).optional(),
  model: z.string().trim().min(1).max(100).optional(),
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();

    const rawBody = await request.json().catch(() => null);
    const parsed = AskDocumentsSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new BadRequestError(parsed.error.issues[0]?.message || 'Invalid document question.');
    }

    // Route through the existing AIOrchestratorService (single orchestration path)
    const response = await AIOrchestratorService.chat(user._id, {
      message: parsed.data.question,
      conversationId: parsed.data.conversationId,
      attachmentIds: parsed.data.fileIds,
      provider: parsed.data.provider,
      model: parsed.data.model,
      idempotencyKey: parsed.data.idempotencyKey,
    });

    return ApiResponseHandler.success(response);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

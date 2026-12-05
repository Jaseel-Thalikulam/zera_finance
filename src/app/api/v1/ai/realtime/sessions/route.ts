import { NextRequest } from 'next/server';
import { z } from 'zod';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { BadRequestError } from '@/lib/errors/app-error';
import { AIProviderType } from '@/types/enums';
import { RealtimeSessionManager } from '@/modules/ai/realtime/realtime-session-manager';

const CreateSessionSchema = z.object({
  conversationId: z.string().trim().min(1).max(64).optional(),
  provider: z.nativeEnum(AIProviderType).optional(),
  model: z.string().trim().min(1).max(100).optional(),
  voice: z.string().trim().min(1).max(40).optional(),
});

export async function GET() {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();
    const sessions = await RealtimeSessionManager.listUserSessions(user._id);
    return ApiResponseHandler.success({ sessions });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();

    const rawBody = await request.json().catch(() => ({}));
    const parsed = CreateSessionSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new BadRequestError(parsed.error.issues[0]?.message || 'Invalid session request.');
    }

    const created = await RealtimeSessionManager.createSession({
      userId: user._id,
      conversationId: parsed.data.conversationId,
      provider: parsed.data.provider,
      model: parsed.data.model,
      voice: parsed.data.voice,
    });

    return ApiResponseHandler.created(created);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

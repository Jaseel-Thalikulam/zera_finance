import { NextRequest } from 'next/server';
import { z } from 'zod';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { BadRequestError } from '@/lib/errors/app-error';
import { RealtimeSessionManager } from '@/modules/ai/realtime/realtime-session-manager';

const PersistTurnSchema = z
  .object({
    userTranscript: z.string().max(4000).optional(),
    assistantResponse: z.string().max(4000).optional(),
    interrupted: z.boolean().optional(),
    sessionSecret: z.string().trim().min(1).max(200).optional(),
  })
  .refine((d) => Boolean(d.userTranscript?.trim() || d.assistantResponse?.trim()), {
    message: 'userTranscript or assistantResponse is required.',
  });

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();
    const { id } = await context.params;

    const rawBody = await request.json().catch(() => null);
    const parsed = PersistTurnSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new BadRequestError(parsed.error.issues[0]?.message || 'Invalid turn payload.');
    }

    const res = await RealtimeSessionManager.persistTurn(user._id, id, {
      userTranscript: parsed.data.userTranscript,
      assistantResponse: parsed.data.assistantResponse,
      interrupted: parsed.data.interrupted,
      sessionSecret: parsed.data.sessionSecret,
    });

    return ApiResponseHandler.created(res);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

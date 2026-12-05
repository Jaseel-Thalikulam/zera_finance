import { NextRequest } from 'next/server';
import { z } from 'zod';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { BadRequestError } from '@/lib/errors/app-error';
import { RealtimeSessionManager } from '@/modules/ai/realtime/realtime-session-manager';

const ExecuteToolSchema = z.object({
  toolCallId: z.string().trim().min(1).max(120),
  toolName: z.string().trim().min(1).max(100),
  arguments: z.record(z.string(), z.unknown()).default({}),
  sessionSecret: z.string().trim().min(1).max(200).optional(),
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
    const parsed = ExecuteToolSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new BadRequestError(parsed.error.issues[0]?.message || 'Invalid tool request.');
    }

    const result = await RealtimeSessionManager.executeAuthorizedTool(user._id, id, {
      toolCallId: parsed.data.toolCallId,
      toolName: parsed.data.toolName,
      arguments: parsed.data.arguments,
      sessionSecret: parsed.data.sessionSecret,
    });

    return ApiResponseHandler.success(result);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

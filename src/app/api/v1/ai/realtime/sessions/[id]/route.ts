import { NextRequest } from 'next/server';
import { z } from 'zod';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { BadRequestError } from '@/lib/errors/app-error';
import { RealtimeSessionManager } from '@/modules/ai/realtime/realtime-session-manager';

const UpdateSessionSchema = z.object({
  action: z.enum(['connect', 'active', 'interrupt', 'fail', 'end', 'reconnect']),
  sessionSecret: z.string().trim().min(1).max(200).optional(),
  failureReason: z.string().trim().max(380).optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();
    const { id } = await context.params;

    const rawBody = await request.json().catch(() => null);
    const parsed = UpdateSessionSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new BadRequestError(parsed.error.issues[0]?.message || 'Invalid session update.');
    }

    if (parsed.data.action === 'reconnect') {
      const reconnected = await RealtimeSessionManager.reconnectSession(user._id, id);
      return ApiResponseHandler.success(reconnected);
    }

    const session = await RealtimeSessionManager.transitionSession(
      user._id,
      id,
      parsed.data.action,
      {
        sessionSecret: parsed.data.sessionSecret,
        failureReason: parsed.data.failureReason,
      }
    );

    return ApiResponseHandler.success({ session });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();
    const { id } = await context.params;

    const session = await RealtimeSessionManager.transitionSession(user._id, id, 'end');
    return ApiResponseHandler.success({ session });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

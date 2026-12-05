import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { ValidationError, RateLimitError } from '@/lib/errors/app-error';
import { ResponseMessages } from '@/lib/constants/messages';
import { AI_LIMITS } from '@/lib/constants/ai';
import { RateLimiter } from '@/lib/utils/rate-limiter';
import { AIActionExecuteSchema } from '@/lib/validators/ai.validator';
import { ActionExecutionService } from '@/modules/ai/actions/action-execution-service';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await AuthService.requireAuth();
    const rl = RateLimiter.consume(`ai_action_exec:${user._id.toString()}`, {
      windowMs: AI_LIMITS.RATE_LIMIT_WINDOW_MS,
      max: AI_LIMITS.MAX_ACTION_REQUESTS_PER_MINUTE,
    });
    if (!rl.isAllowed) {
      throw new RateLimitError(ResponseMessages.AI_RATE_LIMIT_EXCEEDED);
    }
    const { id } = await context.params;
    const rawBody = await request.json();
    await connectToDatabase();

    const parsed = AIActionExecuteSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }

    const action = await ActionExecutionService.executeAction(
      user._id.toString(),
      id,
      parsed.data,
      {
        auditContext: {
          ipAddress: request.headers.get('x-forwarded-for') ?? undefined,
          userAgent: request.headers.get('user-agent') ?? undefined,
        },
      }
    );
    return ApiResponseHandler.success({ action });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

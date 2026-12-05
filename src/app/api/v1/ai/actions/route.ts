import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { HttpStatus } from '@/lib/constants/http-status';
import { ValidationError, RateLimitError } from '@/lib/errors/app-error';
import { ResponseMessages } from '@/lib/constants/messages';
import { AI_LIMITS } from '@/lib/constants/ai';
import { RateLimiter } from '@/lib/utils/rate-limiter';
import {
  AIActionListQuerySchema,
  CreateAIActionSchema,
} from '@/lib/validators/ai.validator';
import { ActionAuthorizationService } from '@/modules/ai/actions/action-authorization-service';
import { ActionPolicy } from '@/modules/ai/actions/action-policy';
import { ActionRegistry } from '@/modules/ai/actions/action-registry';

export async function GET(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();

    const rawQuery = Object.fromEntries(request.nextUrl.searchParams.entries());
    const parsed = AIActionListQuerySchema.safeParse(rawQuery);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }

    const result = await ActionAuthorizationService.listActions(
      user._id.toString(),
      parsed.data
    );
    return ApiResponseHandler.success({
      ...result,
      executionEnabled: ActionPolicy.isExecutionEnabled(),
      allowlistedTypes: ActionRegistry.listAllowlistedActions(),
    });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    const rl = RateLimiter.consume(`ai_action_create:${user._id.toString()}`, {
      windowMs: AI_LIMITS.RATE_LIMIT_WINDOW_MS,
      max: AI_LIMITS.MAX_ACTION_REQUESTS_PER_MINUTE,
    });
    if (!rl.isAllowed) {
      throw new RateLimitError(ResponseMessages.AI_RATE_LIMIT_EXCEEDED);
    }
    const body = await request.json();
    await connectToDatabase();

    const parsed = CreateAIActionSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }

    const action = await ActionAuthorizationService.createActionProposal(
      user._id.toString(),
      parsed.data
    );
    return ApiResponseHandler.success({ action }, HttpStatus.CREATED);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

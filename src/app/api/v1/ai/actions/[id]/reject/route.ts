import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { ValidationError } from '@/lib/errors/app-error';
import { ResponseMessages } from '@/lib/constants/messages';
import { AIActionDecisionSchema } from '@/lib/validators/ai.validator';
import { ActionAuthorizationService } from '@/modules/ai/actions/action-authorization-service';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id } = await context.params;
    const rawBody = await request.json().catch(() => ({}));
    await connectToDatabase();

    const parsed = AIActionDecisionSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }

    const action = await ActionAuthorizationService.rejectAction(
      user._id.toString(),
      id,
      parsed.data
    );
    return ApiResponseHandler.success({ action });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

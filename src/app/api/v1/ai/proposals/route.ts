import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { HttpStatus } from '@/lib/constants/http-status';
import { ValidationError } from '@/lib/errors/app-error';
import { ResponseMessages } from '@/lib/constants/messages';
import {
  AIProposalListQuerySchema,
  CreateAIProposalSchema,
} from '@/lib/validators/ai.validator';
import { AIProposalService } from '@/modules/ai/proposals/proposal-service';

export async function GET(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();

    const rawQuery = Object.fromEntries(request.nextUrl.searchParams.entries());
    const parsed = AIProposalListQuerySchema.safeParse(rawQuery);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }

    const result = await AIProposalService.listProposals(user._id.toString(), parsed.data);
    return ApiResponseHandler.success(result);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    const body = await request.json();
    await connectToDatabase();

    const parsed = CreateAIProposalSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(ResponseMessages.VALIDATION_FAILED, parsed.error.flatten());
    }

    const proposal = await AIProposalService.createProposal(user._id.toString(), parsed.data);
    return ApiResponseHandler.success({ proposal }, HttpStatus.CREATED);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { AIConversationService } from '@/services/ai-conversation-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';

export async function GET(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    await connectToDatabase();

    const page = request.nextUrl.searchParams.get('page') ?? undefined;
    const limit = request.nextUrl.searchParams.get('limit') ?? undefined;
    const q = request.nextUrl.searchParams.get('q') ?? undefined;
    const status = request.nextUrl.searchParams.get('status') ?? undefined;

    const result = await AIConversationService.listConversations(user._id, {
      page,
      limit,
      q,
      status: status as import('@/types/enums').AIConversationStatus | undefined,
    });
    return ApiResponseHandler.success(result);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { user } = await AuthService.requireAuth();
    const body = await request.json().catch(() => ({}));
    await connectToDatabase();

    const ipAddress = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const userAgent = request.headers.get('user-agent') || 'unknown';

    const conversation = await AIConversationService.createConversation(user._id, body, {
      ipAddress,
      userAgent,
    });
    return ApiResponseHandler.created({ conversation });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

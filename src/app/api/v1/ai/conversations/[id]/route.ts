import { NextRequest } from 'next/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { AIConversationService } from '@/services/ai-conversation-service';
import { ApiResponseHandler } from '@/lib/utils/api-response';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(request: NextRequest, context: RouteContext) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id } = await context.params;
    await connectToDatabase();

    const page = request.nextUrl.searchParams.get('page') ?? undefined;
    const limit = request.nextUrl.searchParams.get('limit') ?? undefined;

    const result = await AIConversationService.getConversationWithMessages(user._id, id, {
      page,
      limit,
    });
    return ApiResponseHandler.success(result);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id } = await context.params;
    const body = await request.json();
    await connectToDatabase();

    const ipAddress = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const userAgent = request.headers.get('user-agent') || 'unknown';

    const conversation = await AIConversationService.updateConversation(user._id, id, body, {
      ipAddress,
      userAgent,
    });
    return ApiResponseHandler.success({ conversation });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const { user } = await AuthService.requireAuth();
    const { id } = await context.params;
    await connectToDatabase();

    const ipAddress = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const userAgent = request.headers.get('user-agent') || 'unknown';

    await AIConversationService.deleteConversation(user._id, id, {
      ipAddress,
      userAgent,
    });
    return ApiResponseHandler.success({ deleted: true });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

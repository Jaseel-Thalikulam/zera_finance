/**
 * WealthOS - Current User Profile API Route
 * GET /api/v1/auth/me
 */

import { AuthService } from '@/lib/auth';
import { ApiResponseHandler } from '@/lib/utils/api-response';

export async function GET() {
  try {
    const { user, session } = await AuthService.requireAuth();

    return ApiResponseHandler.success({
      user,
      session: {
        id: session._id,
        expiresAt: session.expiresAt,
        lastUsedAt: session.lastUsedAt,
      },
    });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

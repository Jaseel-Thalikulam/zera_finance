/**
 * WealthOS - Logout API Route
 * POST /api/v1/auth/logout
 */

import { NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import { AuthService } from '@/lib/auth';
import { config } from '@/config';
import { AuditService } from '@/services/audit-service';
import { ResponseMessages } from '@/lib/constants/messages';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { AuditAction, AuditEntityType } from '@/types/enums';

export async function POST(request: NextRequest) {
  try {
    const cookieStore = await cookies();
    const sessionCookie = cookieStore.get(config.auth.sessionCookieName);

    if (sessionCookie && sessionCookie.value) {
      // Validate session to obtain user ID for audit log
      const auth = await AuthService.validateSession(sessionCookie.value);
      if (auth) {
        const ipAddress = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
        const userAgent = request.headers.get('user-agent') || 'unknown';

        await AuditService.log({
          userId: auth.user._id,
          entityType: AuditEntityType.SESSION,
          entityId: auth.session._id,
          action: AuditAction.LOGOUT,
          ipAddress,
          userAgent,
        });
      }

      // Invalidate session in database
      await AuthService.invalidateSession(sessionCookie.value);
    }

    // Always clear session cookie from client
    await AuthService.clearSessionCookie();

    return ApiResponseHandler.success({
      message: ResponseMessages.AUTH_LOGOUT_SUCCESS,
    });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

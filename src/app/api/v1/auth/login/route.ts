/**
 * WealthOS - Login API Route
 * POST /api/v1/auth/login
 */

import { NextRequest } from 'next/server';
import { LoginUserSchema } from '@/lib/validators';
import { AuthService } from '@/lib/auth';
import { RateLimiter } from '@/lib/utils/rate-limiter';
import { AuditService } from '@/services/audit-service';
import { connectToDatabase } from '@/lib/mongodb';
import { User } from '@/models';
import { AppError, UnauthorizedError } from '@/lib/errors/app-error';
import { HttpStatus } from '@/lib/constants/http-status';
import { ResponseMessages } from '@/lib/constants/messages';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { AuditAction, AuditEntityType } from '@/types/enums';

// 5 attempts per 15 minutes window per IP + Email
const RATE_LIMIT_CONFIG = {
  windowMs: 15 * 60 * 1000,
  max: 5,
};

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const validatedData = LoginUserSchema.parse(body);

    const ipAddress = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const userAgent = request.headers.get('user-agent') || 'unknown';
    const rateLimitKey = `login:${ipAddress}:${validatedData.email}`;

    // Rate Limiting Check
    const rateLimit = RateLimiter.consume(rateLimitKey, RATE_LIMIT_CONFIG);
    if (!rateLimit.isAllowed) {
      throw new AppError(
        `Too many login attempts. Please try again in ${rateLimit.resetInSeconds} seconds.`,
        HttpStatus.TOO_MANY_REQUESTS,
        true,
        { retryAfter: rateLimit.resetInSeconds }
      );
    }

    await connectToDatabase();

    // Query user by email, explicitly including passwordHash for verification
    const user = await User.findOne({ email: validatedData.email }).select('+passwordHash');

    // Prevent timing & enumeration attacks: verify even if user is not found
    const dummyHash = '$argon2id$v=19$m=19456,t=2,p=1$eG9yZXhpbXBsZQ$dummyhashpaddingtovalidatelength1234567890';
    const passwordToVerify = user?.passwordHash || dummyHash;
    const isPasswordValid = await AuthService.verifyPassword(passwordToVerify, validatedData.password);

    if (!user || !user.isActive || !isPasswordValid) {
      throw new UnauthorizedError(ResponseMessages.AUTH_INVALID_CREDENTIALS);
    }

    // Reset rate limiter on successful authentication
    RateLimiter.reset(rateLimitKey);

    // Create session and set HttpOnly cookie
    const { session, rawToken } = await AuthService.createSession(user._id, {
      ipAddress,
      userAgent,
    });
    await AuthService.setSessionCookie(rawToken, session.expiresAt);

    // Audit log
    await AuditService.log({
      userId: user._id,
      entityType: AuditEntityType.SESSION,
      entityId: session._id,
      action: AuditAction.LOGIN,
      ipAddress,
      userAgent,
    });

    const userJson = user.toJSON();

    return ApiResponseHandler.success({
      user: userJson,
    });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

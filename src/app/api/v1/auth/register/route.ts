/**
 * WealthOS - Register API Route
 * POST /api/v1/auth/register
 */

import { NextRequest } from 'next/server';
import { RegisterUserSchema } from '@/lib/validators';
import { AuthService } from '@/lib/auth';
import { RateLimiter } from '@/lib/utils/rate-limiter';
import { AuditService } from '@/services/audit-service';
import { connectToDatabase } from '@/lib/mongodb';
import { User } from '@/models';
import { AppError, ConflictError } from '@/lib/errors/app-error';
import { HttpStatus } from '@/lib/constants/http-status';
import { ResponseMessages } from '@/lib/constants/messages';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { AuditAction, AuditEntityType, UserRole } from '@/types/enums';

export async function POST(request: NextRequest) {
  try {
    const ipAddress = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const rateLimit = RateLimiter.consume(`register:${ipAddress}`, {
      windowMs: 15 * 60 * 1000,
      max: 10,
    });
    if (!rateLimit.isAllowed) {
      throw new AppError(
        `Too many registration attempts. Please try again in ${rateLimit.resetInSeconds} seconds.`,
        HttpStatus.TOO_MANY_REQUESTS,
        true,
        { retryAfter: rateLimit.resetInSeconds }
      );
    }

    const body = await request.json();
    const validatedData = RegisterUserSchema.parse(body);

    await connectToDatabase();

    // Check for duplicate email
    const existingUser = await User.findOne({ email: validatedData.email }).lean();
    if (existingUser) {
      throw new ConflictError(ResponseMessages.AUTH_EMAIL_EXISTS);
    }

    // Hash password securely with Argon2id
    const passwordHash = await AuthService.hashPassword(validatedData.password);

    // Create user
    const newUser = await User.create({
      name: validatedData.name,
      email: validatedData.email,
      passwordHash,
      role: UserRole.USER,
      currency: validatedData.currency,
      timezone: validatedData.timezone,
      isActive: true,
    });

    const userAgent = request.headers.get('user-agent') || 'unknown';

    // Create session and set HttpOnly cookie
    const { session, rawToken } = await AuthService.createSession(newUser._id, {
      ipAddress,
      userAgent,
    });
    await AuthService.setSessionCookie(rawToken, session.expiresAt);

    // Audit log
    await AuditService.log({
      userId: newUser._id,
      entityType: AuditEntityType.USER,
      entityId: newUser._id,
      action: AuditAction.CREATE,
      newValues: { email: newUser.email, name: newUser.name },
      ipAddress,
      userAgent,
    });

    const userJson = newUser.toJSON();

    return ApiResponseHandler.success(
      {
        user: userJson,
      },
      HttpStatus.CREATED
    );
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

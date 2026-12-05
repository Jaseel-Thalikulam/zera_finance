/**
 * WealthOS - WebAuthn Authentication Options
 * POST /api/v1/auth/webauthn/login/options
 */

import { NextRequest } from 'next/server';
import { generateAuthenticationOptions } from '@simplewebauthn/server';
import type { AuthenticatorTransport } from '@simplewebauthn/server';
import { z } from 'zod';
import { connectToDatabase } from '@/lib/mongodb';
import { User, WebAuthnChallenge, WebAuthnCredential } from '@/models';
import { RateLimiter } from '@/lib/utils/rate-limiter';
import { AppError } from '@/lib/errors/app-error';
import { HttpStatus } from '@/lib/constants/http-status';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { getWebAuthnConfig, WEBAUTHN_CHALLENGE_TTL_MS } from '@/lib/webauthn';

const LoginOptionsSchema = z
  .object({
    email: z.string().trim().email().optional(),
  })
  .optional();

const RATE_LIMIT_CONFIG = {
  windowMs: 15 * 60 * 1000,
  max: 20,
};

export async function POST(request: NextRequest) {
  try {
    const ipAddress = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const rateLimit = RateLimiter.consume(`webauthn:login:options:${ipAddress}`, RATE_LIMIT_CONFIG);
    if (!rateLimit.isAllowed) {
      throw new AppError(
        `Too many biometric login attempts. Please try again in ${rateLimit.resetInSeconds} seconds.`,
        HttpStatus.TOO_MANY_REQUESTS,
        true,
        { retryAfter: rateLimit.resetInSeconds }
      );
    }

    let rawBody: unknown = undefined;
    try {
      rawBody = await request.json();
    } catch {
      rawBody = undefined;
    }
    const parsed = LoginOptionsSchema.parse(rawBody);

    await connectToDatabase();

    let matchedUserId = undefined;
    let allowCredentials:
      | Array<{ id: string; transports?: AuthenticatorTransport[] }>
      | undefined = undefined;

    if (parsed?.email) {
      const user = await User.findOne({ email: parsed.email.toLowerCase(), isActive: true }).lean();
      if (user) {
        matchedUserId = user._id;
        const creds = await WebAuthnCredential.find({ userId: user._id }).lean();
        if (creds.length > 0) {
          allowCredentials = creds.map((c) => ({
            id: c.credentialId,
            transports: c.transports as AuthenticatorTransport[],
          }));
        }
      }
    }

    const { rpID } = getWebAuthnConfig(request);
    const options = await generateAuthenticationOptions({
      rpID,
      userVerification: 'required',
      ...(allowCredentials ? { allowCredentials } : {}),
    });

    await WebAuthnChallenge.create({
      challenge: options.challenge,
      type: 'authentication',
      ...(matchedUserId ? { userId: matchedUserId } : {}),
      expiresAt: new Date(Date.now() + WEBAUTHN_CHALLENGE_TTL_MS),
    });

    return ApiResponseHandler.success(options);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

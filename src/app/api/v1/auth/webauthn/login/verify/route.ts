/**
 * WealthOS - WebAuthn Authentication Verification
 * POST /api/v1/auth/webauthn/login/verify
 */

import { NextRequest } from 'next/server';
import { verifyAuthenticationResponse } from '@simplewebauthn/server';
import type { AuthenticationResponseJSON, AuthenticatorTransport } from '@simplewebauthn/server';
import { z } from 'zod';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { User, WebAuthnChallenge, WebAuthnCredential } from '@/models';
import { AuditService } from '@/services/audit-service';
import { RateLimiter } from '@/lib/utils/rate-limiter';
import { AuditAction, AuditEntityType } from '@/types/enums';
import { AppError, BadRequestError, UnauthorizedError } from '@/lib/errors/app-error';
import { HttpStatus } from '@/lib/constants/http-status';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { getWebAuthnConfig } from '@/lib/webauthn';

const LoginVerifySchema = z.object({
  response: z.custom<AuthenticationResponseJSON>(
    (val) => Boolean(val && typeof val === 'object' && 'id' in val && 'response' in val),
    'Valid WebAuthn authentication response is required.'
  ),
});

const RATE_LIMIT_CONFIG = {
  windowMs: 15 * 60 * 1000,
  max: 10,
};

function extractChallengeFromClientData(clientDataJSON: string): string {
  try {
    const decoded = JSON.parse(Buffer.from(clientDataJSON, 'base64url').toString('utf8'));
    if (typeof decoded?.challenge !== 'string' || !decoded.challenge) {
      throw new Error('Missing challenge');
    }
    return decoded.challenge;
  } catch {
    throw new BadRequestError('Malformed WebAuthn clientDataJSON.');
  }
}

export async function POST(request: NextRequest) {
  try {
    const ipAddress = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const userAgent = request.headers.get('user-agent') || 'unknown';
    const rateLimitKey = `webauthn:login:verify:${ipAddress}`;

    const rateLimit = RateLimiter.consume(rateLimitKey, RATE_LIMIT_CONFIG);
    if (!rateLimit.isAllowed) {
      throw new AppError(
        `Too many biometric verification attempts. Please try again in ${rateLimit.resetInSeconds} seconds.`,
        HttpStatus.TOO_MANY_REQUESTS,
        true,
        { retryAfter: rateLimit.resetInSeconds }
      );
    }

    const body = await request.json();
    const parsed = LoginVerifySchema.parse(body);

    await connectToDatabase();

    const challengeStr = extractChallengeFromClientData(parsed.response.response.clientDataJSON);
    const challengeDoc = await WebAuthnChallenge.findOneAndDelete({
      challenge: challengeStr,
      type: 'authentication',
      expiresAt: { $gt: new Date() },
    });

    if (!challengeDoc) {
      throw new UnauthorizedError('Biometric login challenge expired or invalid.');
    }

    const credDoc = await WebAuthnCredential.findOne({ credentialId: parsed.response.id });
    if (!credDoc) {
      throw new UnauthorizedError('Biometric credential not recognized.');
    }

    if (challengeDoc.userId && credDoc.userId.toString() !== challengeDoc.userId.toString()) {
      throw new UnauthorizedError('Biometric credential does not match requested account.');
    }

    const user = await User.findOne({ _id: credDoc.userId, isActive: true });
    if (!user) {
      throw new UnauthorizedError('Account not found or inactive.');
    }

    const { rpID, origin } = getWebAuthnConfig(request);
    const verification = await verifyAuthenticationResponse({
      response: parsed.response,
      expectedChallenge: challengeDoc.challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
      credential: {
        id: credDoc.credentialId,
        publicKey: new Uint8Array(Buffer.from(credDoc.publicKey, 'base64')),
        counter: credDoc.counter,
        transports: credDoc.transports as AuthenticatorTransport[],
      },
    });

    if (!verification.verified) {
      throw new UnauthorizedError('Biometric verification failed.');
    }

    credDoc.counter = verification.authenticationInfo.newCounter;
    await credDoc.save();

    RateLimiter.reset(rateLimitKey);

    const { session, rawToken } = await AuthService.createSession(user._id, {
      ipAddress,
      userAgent,
    });
    await AuthService.setSessionCookie(rawToken, session.expiresAt);

    await AuditService.log({
      userId: user._id,
      entityType: AuditEntityType.SESSION,
      entityId: session._id,
      action: AuditAction.LOGIN,
      ipAddress,
      userAgent,
      newValues: {
        method: 'WEBAUTHN',
        credentialId: credDoc._id.toString(),
      },
    });

    return ApiResponseHandler.success({
      user: user.toJSON(),
    });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

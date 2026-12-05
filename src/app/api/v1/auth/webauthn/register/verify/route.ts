/**
 * WealthOS - WebAuthn Registration Verification
 * POST /api/v1/auth/webauthn/register/verify
 */

import { NextRequest } from 'next/server';
import { verifyRegistrationResponse } from '@simplewebauthn/server';
import type { RegistrationResponseJSON } from '@simplewebauthn/server';
import { z } from 'zod';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { WebAuthnChallenge, WebAuthnCredential } from '@/models';
import { AuditService } from '@/services/audit-service';
import { AuditAction, AuditEntityType } from '@/types/enums';
import { BadRequestError } from '@/lib/errors/app-error';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { detectBiometricDeviceName, getWebAuthnConfig } from '@/lib/webauthn';

const RegisterVerifySchema = z.object({
  response: z.custom<RegistrationResponseJSON>(
    (val) => Boolean(val && typeof val === 'object' && 'id' in val && 'response' in val),
    'Valid WebAuthn registration response is required.'
  ),
  deviceName: z.string().trim().min(1).max(120).optional(),
});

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
    const auth = await AuthService.requireAuth();
    const body = await request.json();
    const parsed = RegisterVerifySchema.parse(body);

    await connectToDatabase();

    const challengeStr = extractChallengeFromClientData(parsed.response.response.clientDataJSON);
    const challengeDoc = await WebAuthnChallenge.findOneAndDelete({
      challenge: challengeStr,
      type: 'registration',
      userId: auth.user._id,
      expiresAt: { $gt: new Date() },
    });

    if (!challengeDoc) {
      throw new BadRequestError('Biometric registration challenge expired or invalid.');
    }

    const { rpID, origin } = getWebAuthnConfig(request);
    const verification = await verifyRegistrationResponse({
      response: parsed.response,
      expectedChallenge: challengeDoc.challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
    });

    if (!verification.verified || !verification.registrationInfo) {
      throw new BadRequestError('Biometric credential verification failed.');
    }

    const { credential } = verification.registrationInfo;
    const userAgent = request.headers.get('user-agent');
    const ipAddress = request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const deviceName = parsed.deviceName || detectBiometricDeviceName(userAgent);

    const savedCredential = await WebAuthnCredential.create({
      userId: auth.user._id,
      credentialId: credential.id,
      publicKey: Buffer.from(credential.publicKey).toString('base64'),
      counter: credential.counter,
      deviceName,
      transports: credential.transports || [],
    });

    await AuditService.log({
      userId: auth.user._id,
      entityType: AuditEntityType.USER,
      entityId: auth.user._id,
      action: AuditAction.UPDATE,
      ipAddress,
      userAgent: userAgent || 'unknown',
      newValues: {
        event: 'WEBAUTHN_CREDENTIAL_REGISTERED',
        deviceName,
      },
    });

    return ApiResponseHandler.created({
      credential: savedCredential.toJSON(),
    });
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

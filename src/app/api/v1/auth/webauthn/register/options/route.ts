/**
 * WealthOS - WebAuthn Registration Options
 * POST /api/v1/auth/webauthn/register/options
 */

import { NextRequest } from 'next/server';
import { generateRegistrationOptions } from '@simplewebauthn/server';
import type { AuthenticatorTransport } from '@simplewebauthn/server';
import { AuthService } from '@/lib/auth';
import { connectToDatabase } from '@/lib/mongodb';
import { WebAuthnChallenge, WebAuthnCredential } from '@/models';
import { ApiResponseHandler } from '@/lib/utils/api-response';
import { getWebAuthnConfig, WEBAUTHN_CHALLENGE_TTL_MS } from '@/lib/webauthn';

export async function POST(request: NextRequest) {
  try {
    const auth = await AuthService.requireAuth();
    await connectToDatabase();

    const { rpID, rpName } = getWebAuthnConfig(request);
    const existingCredentials = await WebAuthnCredential.find({ userId: auth.user._id }).lean();

    const options = await generateRegistrationOptions({
      rpName,
      rpID,
      userName: auth.user.email,
      userID: new TextEncoder().encode(auth.user._id.toString()),
      userDisplayName: auth.user.name || auth.user.email,
      attestationType: 'none',
      excludeCredentials: existingCredentials.map((cred) => ({
        id: cred.credentialId,
        transports: cred.transports as AuthenticatorTransport[],
      })),
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'preferred',
      },
    });

    await WebAuthnChallenge.create({
      challenge: options.challenge,
      type: 'registration',
      userId: auth.user._id,
      expiresAt: new Date(Date.now() + WEBAUTHN_CHALLENGE_TTL_MS),
    });

    return ApiResponseHandler.success(options);
  } catch (error) {
    return ApiResponseHandler.error(error);
  }
}

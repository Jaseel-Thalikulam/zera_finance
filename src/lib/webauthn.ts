/**
 * WealthOS - WebAuthn Relying Party & Device Helpers
 * Dynamically derives rpID and origin from request headers or NEXT_PUBLIC_APP_URL.
 */

import { NextRequest } from 'next/server';

export const WEBAUTHN_CHALLENGE_TTL_MS = 5 * 60 * 1000;

export interface WebAuthnRpConfig {
  rpID: string;
  rpName: string;
  origin: string;
}

export function getWebAuthnConfig(request: NextRequest): WebAuthnRpConfig {
  const rpName = 'WealthOS';
  const rawHost =
    request.headers.get('x-forwarded-host')?.split(',')[0].trim() ||
    request.headers.get('host')?.trim();

  if (rawHost) {
    const rpID = rawHost.split(':')[0].toLowerCase();
    const isLocal = rpID === 'localhost' || rpID === '127.0.0.1';
    const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0].trim();
    const protocol = forwardedProto || (isLocal ? 'http' : 'https');
    return {
      rpID,
      rpName,
      origin: `${protocol}://${rawHost}`,
    };
  }

  const vercelHost =
    process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() || process.env.VERCEL_URL?.trim();
  const appUrl =
    process.env.NEXT_PUBLIC_APP_URL ||
    (vercelHost ? `https://${vercelHost}` : 'http://localhost:3000');
  const parsed = new URL(appUrl);
  return {
    rpID: parsed.hostname.toLowerCase(),
    rpName,
    origin: parsed.origin,
  };
}

export function detectBiometricDeviceName(userAgent: string | null | undefined): string {
  const ua = (userAgent || '').toLowerCase();
  if (ua.includes('iphone')) return 'iPhone (Face ID / Touch ID)';
  if (ua.includes('ipad')) return 'iPad (Face ID / Touch ID)';
  if (ua.includes('macintosh') || ua.includes('mac os')) return 'Mac (Touch ID)';
  if (ua.includes('android')) return 'Android Biometrics';
  if (ua.includes('windows')) return 'Windows Hello';
  return 'Biometric Passkey';
}

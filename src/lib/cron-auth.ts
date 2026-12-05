/**
 * WealthOS - Internal Cron Bearer Authorization Helper
 * Constant-time comparison against server-side CRON_SECRET.
 */

import crypto from 'node:crypto';
import { NextRequest } from 'next/server';

export function verifyCronSecret(authHeader: string | null, expectedSecret?: string): boolean {
  if (!expectedSecret || !authHeader || !authHeader.startsWith('Bearer ')) {
    return false;
  }
  const provided = authHeader.slice(7).trim();
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expectedSecret, 'utf8');
  if (a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

export function extractCronAuthHeader(request: NextRequest): string | null {
  const authHeader = request.headers.get('authorization');
  if (authHeader) return authHeader;
  const legacySecret = request.headers.get('x-cron-secret');
  return legacySecret ? `Bearer ${legacySecret}` : null;
}

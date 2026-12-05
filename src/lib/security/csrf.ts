/**
 * WealthOS - CSRF & Same-Origin Verification Helper (Phase 8.6)
 * Protects cookie-authenticated state-changing API endpoints against cross-site requests
 * without breaking SSE streaming or same-origin requests.
 */

import type { NextRequest } from 'next/server';

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function verifySameOriginRequest(request: NextRequest): {
  allowed: boolean;
  reason?: string;
} {
  if (!STATE_CHANGING_METHODS.has(request.method.toUpperCase())) {
    return { allowed: true };
  }

  const secFetchSite = request.headers.get('sec-fetch-site');
  if (secFetchSite === 'cross-site') {
    return { allowed: false, reason: 'Cross-site request blocked by CSRF policy.' };
  }

  const origin = request.headers.get('origin');
  const referer = request.headers.get('referer');
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host');

  // If cookie-authenticated in a browser (Sec-Fetch-Site present and not same-origin), require matching Origin/Referer
  if (
    request.cookies.get('wealthos_session')?.value &&
    secFetchSite &&
    secFetchSite !== 'same-origin' &&
    !origin &&
    !referer
  ) {
    return {
      allowed: false,
      reason: 'Missing Origin and Referer on cookie-authenticated state-changing request.',
    };
  }

  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost !== host) {
        return {
          allowed: false,
          reason: `Origin mismatch (${originHost} !== ${host}).`,
        };
      }
    } catch {
      return { allowed: false, reason: 'Malformed Origin header.' };
    }
  }

  if (!origin && referer && host) {
    try {
      const refererHost = new URL(referer).host;
      if (refererHost !== host) {
        return {
          allowed: false,
          reason: `Referer mismatch (${refererHost} !== ${host}).`,
        };
      }
    } catch {
      return { allowed: false, reason: 'Malformed Referer header.' };
    }
  }

  return { allowed: true };
}

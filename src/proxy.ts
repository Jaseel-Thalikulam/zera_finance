/**
 * WealthOS - Next.js Route Protection & API CSRF Proxy
 * Redirects unauthenticated visitors away from protected app areas,
 * redirects authenticated users away from guest-only pages, and enforces
 * same-origin CSRF checks on cookie-authenticated state-changing API routes.
 */

import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { verifySameOriginRequest } from '@/lib/security/csrf';

const SESSION_COOKIE_NAME = 'wealthos_session';

const PROTECTED_PREFIXES = [
  '/dashboard',
  '/accounts',
  '/categories',
  '/transactions',
  '/budgets',
  '/recurring-transactions',
  '/subscriptions',
  '/loans',
  '/investments',
  '/assets',
  '/goals',
  '/intelligence',
  '/imports',
  '/analytics',
  '/planning',
  '/assistant',
  '/settings',
];

const GUEST_ONLY_ROUTES = ['/login', '/register'];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Enforce same-origin CSRF protection on state-changing API routes
  if (pathname.startsWith('/api/') && !pathname.startsWith('/api/v1/internal/cron/')) {
    const csrfCheck = verifySameOriginRequest(request);
    if (!csrfCheck.allowed) {
      return NextResponse.json(
        {
          success: false,
          error: {
            code: 'ForbiddenError',
            message: csrfCheck.reason || 'CSRF validation failed.',
          },
        },
        { status: 403 }
      );
    }
    return NextResponse.next();
  }

  const sessionToken = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const isAuthenticated = Boolean(sessionToken);

  // 1. Guest-only routes: redirect logged-in users to /dashboard
  const isGuestOnly = GUEST_ONLY_ROUTES.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`)
  );
  if (isGuestOnly && isAuthenticated) {
    const dashboardUrl = new URL('/dashboard', request.url);
    return NextResponse.redirect(dashboardUrl);
  }

  // 2. Protected routes: redirect unauthenticated users to /login
  const isProtected = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
  if (isProtected && !isAuthenticated) {
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('redirect', pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt).*)',
  ],
};

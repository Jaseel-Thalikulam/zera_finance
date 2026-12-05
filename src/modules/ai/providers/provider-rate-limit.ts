/**
 * WealthOS - Provider HTTP 429 Classification Helper (Phase 8.14)
 * Distinguishes external AI provider quota/rate limits from WealthOS application rate limits
 * without ever exposing API keys or sensitive provider payload internals.
 */

import { AIProviderType } from '@/types/enums';
import { RateLimitError } from '@/lib/errors/app-error';

export type RateLimitSource =
  | 'APPLICATION_RATE_LIMIT'
  | 'PROVIDER_RATE_LIMIT'
  | 'PROVIDER_QUOTA_EXCEEDED';

export interface RateLimitMetadata {
  source: RateLimitSource;
  provider?: AIProviderType;
  providerCode?: string;
  window?: 'minute' | 'day';
  limit?: number;
  currentUsage?: number;
  resetAt?: string;
  retryAfterSeconds?: number;
  requestId?: string;
}

export async function createProviderRateLimitError(
  provider: AIProviderType,
  response: Response
): Promise<RateLimitError> {
  const retryAfterHeader = response.headers.get('retry-after');
  let retryAfterSeconds: number | undefined;
  if (retryAfterHeader) {
    const parsed = Number.parseInt(retryAfterHeader.trim(), 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      retryAfterSeconds = parsed;
    }
  }

  let providerCode: string | undefined;
  let isQuotaExceeded = false;

  try {
    const body = (await response.json()) as {
      error?: { code?: string; type?: string; status?: string };
    } | null;
    const rawCode = body?.error?.code || body?.error?.type || body?.error?.status;
    if (typeof rawCode === 'string' && rawCode.trim()) {
      providerCode = rawCode.trim().slice(0, 64);
      const lower = providerCode.toLowerCase();
      if (lower.includes('quota') || lower === 'billing_hard_limit_reached') {
        isQuotaExceeded = true;
      }
    }
  } catch {
    // Ignore non-JSON error body
  }

  const source: RateLimitSource = isQuotaExceeded
    ? 'PROVIDER_QUOTA_EXCEEDED'
    : 'PROVIDER_RATE_LIMIT';

  const waitSuffix = retryAfterSeconds
    ? ` Please wait ${retryAfterSeconds}s before retrying.`
    : ' Please try again shortly.';

  const message = isQuotaExceeded
    ? `${provider} API quota exceeded on server configuration. Please check provider billing or quota limits.`
    : `${provider} provider rate limit reached.${waitSuffix}`;

  const details: RateLimitMetadata = {
    source,
    provider,
    ...(providerCode ? { providerCode } : {}),
    ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
  };

  return new RateLimitError(message, details);
}

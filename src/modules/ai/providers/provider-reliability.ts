/**
 * WealthOS - AI Provider Reliability, Timeout, Retry & Error Classification (Phase 8.15)
 * Implements bounded exponential backoff with full jitter for transient 5xx/network outages,
 * strict AbortController cancellation, and zero retries on auth, quota, or bad-request errors.
 */

import { AIProviderType } from '@/types/enums';
import {
  BadRequestError,
  ServiceUnavailableError,
} from '@/lib/errors/app-error';
import { AI_LIMITS } from '@/lib/constants/ai';
import { ResponseMessages } from '@/lib/constants/messages';
import { createProviderRateLimitError } from './provider-rate-limit';

export type ProviderErrorClassification =
  | 'PROVIDER_AUTH_ERROR'
  | 'PROVIDER_QUOTA_EXCEEDED'
  | 'PROVIDER_RATE_LIMIT'
  | 'PROVIDER_INVALID_REQUEST'
  | 'PROVIDER_OUTAGE'
  | 'PROVIDER_TIMEOUT'
  | 'CLIENT_ABORTED'
  | 'PROVIDER_NETWORK_ERROR';

const RETRYABLE_HTTP_STATUSES = new Set([502, 503, 504]);

  function computeJitteredBackoffMs(
    attempt: number,
    retryAfterHeader?: string | null,
    baseMs = 300,
    maxMs = 2500
  ): number {
    if (retryAfterHeader) {
      const parsedSec = Number.parseInt(retryAfterHeader.trim(), 10);
      if (Number.isFinite(parsedSec) && parsedSec > 0) {
        return Math.min(5000, parsedSec * 1000);
      }
    }
    const exp = Math.min(maxMs, baseMs * 2 ** attempt);
    return Math.floor(Math.random() * exp);
  }

  async function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
    if (ms <= 0) return;
    if (signal?.aborted) {
      const abortErr = new Error('Operation aborted');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      const onAbort = () => {
        clearTimeout(timer);
        const abortErr = new Error('Operation aborted');
        abortErr.name = 'AbortError';
        reject(abortErr);
      };
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  function sanitizeUpstreamErrorMessage(raw: string): string {
    return raw
      .replace(/key=[^&\s"']+/gi, 'key=[redacted]')
      .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[redacted]')
      .replace(/sk-[0-9A-Za-z_-]{10,}/g, '[redacted]')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 240);
  }

  async function extractUpstreamErrorDetail(response: Response): Promise<string | null> {
    try {
      const text = await response.clone().text();
      if (!text.trim()) return null;
      try {
        const parsed = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
        const rawMsg =
          (typeof parsed.error === 'object' ? parsed.error?.message : parsed.error) ||
          parsed.message ||
          text;
        return sanitizeUpstreamErrorMessage(String(rawMsg));
      } catch {
        return sanitizeUpstreamErrorMessage(text);
      }
    } catch {
      return null;
    }
  }

  export async function classifyProviderHttpError(
    provider: AIProviderType,
    response: Response
  ): Promise<Error> {
    if (response.status === 429) {
      return createProviderRateLimitError(provider, response);
    }

    if (response.status === 401 || response.status === 403) {
      return new ServiceUnavailableError(
        `${provider} authentication failed on server configuration.`,
        {
          source: 'PROVIDER_AUTH_ERROR' satisfies ProviderErrorClassification,
          provider,
          status: response.status,
        }
      );
    }

    if (response.status === 400 || response.status === 404) {
      const upstreamDetail = await extractUpstreamErrorDetail(response);
      return new BadRequestError(
        upstreamDetail
          ? `${provider} rejected the request or model configuration (HTTP ${response.status}): ${upstreamDetail}`
          : `${provider} rejected the request or model configuration (HTTP ${response.status}).`,
        {
          source: 'PROVIDER_INVALID_REQUEST' satisfies ProviderErrorClassification,
          provider,
          status: response.status,
          ...(upstreamDetail ? { upstreamMessage: upstreamDetail } : {}),
        }
      );
    }

    return new ServiceUnavailableError(
      `${provider} provider returned HTTP ${response.status}.`,
      {
        source: 'PROVIDER_OUTAGE' satisfies ProviderErrorClassification,
        provider,
        status: response.status,
      }
    );
  }

  export async function executeProviderFetchWithRetry(params: {
    provider: AIProviderType;
    url: string;
    init: RequestInit;
    signal?: AbortSignal;
    timeoutMs?: number;
    maxRetries?: number;
    allowRetry?: boolean;
    fetchImpl?: typeof fetch;
  }): Promise<Response> {
    const timeoutMs = params.timeoutMs ?? AI_LIMITS.PROVIDER_REQUEST_TIMEOUT_MS;
    const maxRetries = params.allowRetry === false ? 0 : (params.maxRetries ?? 2);
    const fetchImpl = params.fetchImpl ?? fetch;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (params.signal?.aborted) {
          throw new ServiceUnavailableError('AI request was cancelled by caller.', {
            source: 'CLIENT_ABORTED' satisfies ProviderErrorClassification,
            provider: params.provider,
          });
        }

    const attemptController = new AbortController();
        const onParentAbort = () => attemptController.abort();
        params.signal?.addEventListener('abort', onParentAbort, { once: true });
        const timer = setTimeout(() => attemptController.abort(), timeoutMs);

        try {
          const response = await fetchImpl(params.url, {
            ...params.init,
            signal: attemptController.signal,
          });

          if (response.ok) {
            return response;
          }

          if (RETRYABLE_HTTP_STATUSES.has(response.status) && attempt < maxRetries) {
            await sleepWithSignal(
              computeJitteredBackoffMs(attempt, response.headers.get('retry-after')),
              params.signal
            );
            continue;
          }

          throw await classifyProviderHttpError(params.provider, response);
        } catch (err) {
          if (
            err instanceof BadRequestError ||
            err instanceof ServiceUnavailableError ||
            (err instanceof Error && err.name === 'RateLimitError')
          ) {
            throw err;
          }

          if (err instanceof Error && err.name === 'AbortError') {
            const isCallerCancel = Boolean(params.signal?.aborted);
            throw new ServiceUnavailableError(
              isCallerCancel
                ? 'AI request was cancelled by caller.'
                : ResponseMessages.AI_PROVIDER_TIMEOUT,
              {
                source: (isCallerCancel
                  ? 'CLIENT_ABORTED'
                  : 'PROVIDER_TIMEOUT') satisfies ProviderErrorClassification,
                provider: params.provider,
              }
            );
          }

          if (attempt < maxRetries) {
            await sleepWithSignal(computeJitteredBackoffMs(attempt), params.signal);
            continue;
          }

          throw new ServiceUnavailableError(
            `Failed to reach ${params.provider} AI provider.`,
            {
              source: 'PROVIDER_NETWORK_ERROR' satisfies ProviderErrorClassification,
              provider: params.provider,
            }
          );
        } finally {
          clearTimeout(timer);
          params.signal?.removeEventListener('abort', onParentAbort);
        }
      }

      throw new ServiceUnavailableError(
        `Failed to reach ${params.provider} AI provider.`,
        {
          source: 'PROVIDER_OUTAGE' satisfies ProviderErrorClassification,
          provider: params.provider,
        }
      );
    }

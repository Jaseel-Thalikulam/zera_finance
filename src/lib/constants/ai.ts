/**
 * WealthOS - AI Assistant & Orchestration Configuration Limits (Phase 8.15)
 */

export const AI_LIMITS = {
  MAX_TOOL_CALLS_PER_REQUEST: 5,
  TOOL_EXECUTION_TIMEOUT_MS: 8000,
  PROVIDER_REQUEST_TIMEOUT_MS: 25000,
  MAX_MESSAGE_CHARS: 4000,
  MAX_CONVERSATION_HISTORY_MESSAGES: 20,
  RATE_LIMIT_WINDOW_MS: 60 * 1000,
  MAX_REQUESTS_PER_MINUTE: 15,
  MAX_REQUESTS_PER_DAY: 100,
  MAX_UNTRUSTED_TEXT_CHARS: 300,
  MAX_TOOL_OUTPUT_CHARS: 16000,
  MAX_PROVIDER_RESPONSE_CHARS: 32000,
  MAX_ACTION_REQUESTS_PER_MINUTE: 20,
} as const;

export type AIQuotaTier = 'FREE' | 'PRO' | 'PREMIUM';

export interface AIQuotaPlanConfig {
  tier: AIQuotaTier;
  maxRequestsPerMinute: number;
  maxRequestsPerDay: number;
  maxDailyTokens: number;
  maxConcurrentRealtimeSessions: number;
}

export const AI_QUOTA_PLANS: Record<AIQuotaTier, AIQuotaPlanConfig> = {
  FREE: {
    tier: 'FREE',
    maxRequestsPerMinute: AI_LIMITS.MAX_REQUESTS_PER_MINUTE,
    maxRequestsPerDay: AI_LIMITS.MAX_REQUESTS_PER_DAY,
    maxDailyTokens: 250_000,
    maxConcurrentRealtimeSessions: 2,
  },
  PRO: {
    tier: 'PRO',
    maxRequestsPerMinute: 40,
    maxRequestsPerDay: 500,
    maxDailyTokens: 2_000_000,
    maxConcurrentRealtimeSessions: 3,
  },
  PREMIUM: {
    tier: 'PREMIUM',
    maxRequestsPerMinute: 100,
    maxRequestsPerDay: 2000,
    maxDailyTokens: 10_000_000,
    maxConcurrentRealtimeSessions: 5,
  },
};

export function resolveQuotaPlan(
  tier?: string | null
): AIQuotaPlanConfig {
  const normalized = (tier || process.env.AI_DEFAULT_QUOTA_TIER || 'FREE')
    .trim()
    .toUpperCase() as AIQuotaTier;
  return AI_QUOTA_PLANS[normalized] ?? AI_QUOTA_PLANS.FREE;
}

/**
 * WealthOS - AI Usage & Rate-Limiting Service (Phase 8.14)
 * Enforces atomic per-user persistent rate-limit windows in MongoDB
 * and records token/latency telemetry without storing prompts.
 */

import mongoose from 'mongoose';
import Decimal from 'decimal.js';
import { AIProviderType, AIRequestStatus } from '@/types/enums';
import { AIUsageLog, AIRateLimitWindow, AIUsageRequestType } from '@/models';
import { AI_LIMITS, AIQuotaTier, resolveQuotaPlan } from '@/lib/constants/ai';
import { RateLimitError } from '@/lib/errors/app-error';
import { ResponseMessages } from '@/lib/constants/messages';
import type { RateLimitMetadata } from '@/modules/ai/providers/provider-rate-limit';

export interface EnforceRateLimitResult {
  minuteUsage: number;
  minuteLimit: number;
  dayUsage: number;
  dayLimit: number;
  minuteResetAt: string;
  dayResetAt: string;
}

export class AIUsageService {
  private static async consumeWindowSlot(
    userObjectId: mongoose.Types.ObjectId,
    windowKey: string,
    limit: number,
    expiresAt: Date,
    nowMs: number
  ): Promise<
    | { allowed: true; count: number; expiresAt: Date }
    | {
      allowed: false;
      count: number;
      expiresAt: Date;
      retryAfterSeconds: number;
    }
  > {
    try {
      await AIRateLimitWindow.updateOne(
        { userId: userObjectId, windowKey },
        {
          $setOnInsert: {
            userId: userObjectId,
            windowKey,
            count: 0,
            expiresAt,
          },
        },
        { upsert: true }
      );
    } catch (err: unknown) {
      // Concurrent upsert race on unique index (E11000) is safe to ignore
      const code =
        err && typeof err === 'object' && 'code' in err
          ? (err as { code?: number }).code
          : undefined;
      if (code !== 11000) {
        throw err;
      }
    }

    const updated = await AIRateLimitWindow.findOneAndUpdate(
      {
        userId: userObjectId,
        windowKey,
        count: { $lt: limit },
      },
      { $inc: { count: 1 } },
      { returnDocument: 'after' }
    );

    if (updated) {
      return {
        allowed: true,
        count: updated.count,
        expiresAt: updated.expiresAt,
      };
    }

    const current = await AIRateLimitWindow.findOne({
      userId: userObjectId,
      windowKey,
    }).lean();
    const effectiveExpiresAt = current?.expiresAt ?? expiresAt;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((new Date(effectiveExpiresAt).getTime() - nowMs) / 1000)
    );

    return {
      allowed: false,
      count: current?.count ?? limit,
      expiresAt: effectiveExpiresAt,
      retryAfterSeconds,
    };
  }

  public static async enforceRateLimit(
    userId: string | mongoose.Types.ObjectId,
    overrides?: {
      maxPerMinute?: number;
      maxPerDay?: number;
      maxDailyTokens?: number;
      windowMs?: number;
      nowMs?: number;
      requestId?: string;
    }
  ): Promise<EnforceRateLimitResult> {
    const plan = resolveQuotaPlan();
    const maxPerMinute = overrides?.maxPerMinute ?? plan.maxRequestsPerMinute;
    const maxPerDay = overrides?.maxPerDay ?? plan.maxRequestsPerDay;
    const maxDailyTokens = overrides?.maxDailyTokens ?? plan.maxDailyTokens;
    const windowMs = overrides?.windowMs ?? AI_LIMITS.RATE_LIMIT_WINDOW_MS;
    const dayWindowMs = 24 * 60 * 60 * 1000;
    const now = overrides?.nowMs ?? Date.now();

    const userObjectId = new mongoose.Types.ObjectId(userId.toString());

    const minBucket = Math.floor(now / windowMs);
    const minWindowKey = `min:${windowMs}:${minBucket}`;
    const minExpiresAt = new Date((minBucket + 1) * windowMs);

    const dayBucket = Math.floor(now / dayWindowMs);
    const dayWindowKey = `day:${dayBucket}`;
    const tokWindowKey = `tok:${dayBucket}`;
    const dayExpiresAt = new Date((dayBucket + 1) * dayWindowMs);

    const tokDoc = await AIRateLimitWindow.findOne({
      userId: userObjectId,
      windowKey: tokWindowKey,
    }).lean();
    if (tokDoc && tokDoc.count >= maxDailyTokens) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((new Date(tokDoc.expiresAt).getTime() - now) / 1000)
      );
      const details: RateLimitMetadata = {
        source: 'APPLICATION_RATE_LIMIT',
        window: 'day',
        limit: maxDailyTokens,
        currentUsage: tokDoc.count,
        resetAt: new Date(tokDoc.expiresAt).toISOString(),
        retryAfterSeconds,
        ...(overrides?.requestId ? { requestId: overrides.requestId } : {}),
      };
      throw new RateLimitError(
        `Daily AI token quota reached (${tokDoc.count}/${maxDailyTokens}). Resets at ${details.resetAt}.`,
        details
      );
    }

    const minRes = await this.consumeWindowSlot(
      userObjectId,
      minWindowKey,
      maxPerMinute,
      minExpiresAt,
      now
    );

    if (!minRes.allowed) {
      const details: RateLimitMetadata = {
        source: 'APPLICATION_RATE_LIMIT',
        window: 'minute',
        limit: maxPerMinute,
        currentUsage: minRes.count,
        resetAt: new Date(minRes.expiresAt).toISOString(),
        retryAfterSeconds: minRes.retryAfterSeconds,
        ...(overrides?.requestId ? { requestId: overrides.requestId } : {}),
      };
      throw new RateLimitError(
        `${ResponseMessages.AI_RATE_LIMIT_EXCEEDED} (Wait ${minRes.retryAfterSeconds}s)`,
        details
      );
    }

    const dayRes = await this.consumeWindowSlot(
      userObjectId,
      dayWindowKey,
      maxPerDay,
      dayExpiresAt,
      now
    );

    if (!dayRes.allowed) {
      // Roll back the minute slot since the request was rejected by the daily limit
      await AIRateLimitWindow.updateOne(
        { userId: userObjectId, windowKey: minWindowKey, count: { $gt: 0 } },
        { $inc: { count: -1 } }
      ).catch(() => undefined);

      const details: RateLimitMetadata = {
        source: 'APPLICATION_RATE_LIMIT',
        window: 'day',
        limit: maxPerDay,
        currentUsage: dayRes.count,
        resetAt: new Date(dayRes.expiresAt).toISOString(),
        retryAfterSeconds: dayRes.retryAfterSeconds,
        ...(overrides?.requestId ? { requestId: overrides.requestId } : {}),
      };
      throw new RateLimitError(
        `${ResponseMessages.AI_RATE_LIMIT_EXCEEDED} (Daily limit reached; resets at ${details.resetAt})`,
        details
      );
    }

    return {
      minuteUsage: minRes.count,
      minuteLimit: maxPerMinute,
      dayUsage: dayRes.count,
      dayLimit: maxPerDay,
      minuteResetAt: new Date(minRes.expiresAt).toISOString(),
      dayResetAt: new Date(dayRes.expiresAt).toISOString(),
    };
  }

  public static computeEstimatedCost(
    inputTokens: number,
    outputTokens: number,
    cachedTokens: number = 0
  ): string | null {
    const inRateStr = process.env.AI_INPUT_COST_PER_1M?.trim();
    const outRateStr = process.env.AI_OUTPUT_COST_PER_1M?.trim();
    if (!inRateStr || !outRateStr) return null;

    const cachedRateStr = process.env.AI_CACHED_INPUT_COST_PER_1M?.trim() || inRateStr;

    try {
      const inRate = new Decimal(inRateStr);
      const outRate = new Decimal(outRateStr);
      const cachedRate = new Decimal(cachedRateStr);
      const safeCached = Math.max(0, Math.min(inputTokens, cachedTokens));
      const uncachedInput = Math.max(0, inputTokens - safeCached);

      const cost = inRate
        .times(uncachedInput)
        .dividedBy(1_000_000)
        .plus(cachedRate.times(safeCached).dividedBy(1_000_000))
        .plus(outRate.times(outputTokens).dividedBy(1_000_000));
      return cost.toDecimalPlaces(6).toFixed(6);
    } catch {
      return null;
    }
  }

  public static async recordUsage(params: {
    userId: string | mongoose.Types.ObjectId;
    conversationId?: string | mongoose.Types.ObjectId;
    requestId?: string;
    requestType?: AIUsageRequestType;
    provider: AIProviderType;
    modelName: string;
    inputTokens: number;
    outputTokens: number;
    cachedTokens?: number;
    toolExecutions: number;
    durationMs: number;
    status: AIRequestStatus;
    errorClassification?: string | null;
  }): Promise<string | null> {
    const cachedTokens = params.cachedTokens ?? 0;
    const estimatedCostUsd = this.computeEstimatedCost(
      params.inputTokens,
      params.outputTokens,
      cachedTokens
    );

    const userObjectId = new mongoose.Types.ObjectId(params.userId.toString());

    await AIUsageLog.create({
      userId: userObjectId,
      ...(params.conversationId
        ? { conversationId: new mongoose.Types.ObjectId(params.conversationId.toString()) }
        : {}),
      ...(params.requestId ? { requestId: params.requestId } : {}),
      requestType: params.requestType ?? 'CHAT',
      provider: params.provider,
      modelName: params.modelName,
      inputTokens: params.inputTokens,
      outputTokens: params.outputTokens,
      cachedTokens,
      toolExecutions: params.toolExecutions,
      durationMs: params.durationMs,
      status: params.status,
      errorClassification: params.errorClassification ?? null,
      estimatedCostUsd,
      isCostEstimated: estimatedCostUsd !== null,
    });

    const totalTokens = (params.inputTokens || 0) + (params.outputTokens || 0);
    if (totalTokens > 0) {
      const dayWindowMs = 24 * 60 * 60 * 1000;
      const dayBucket = Math.floor(Date.now() / dayWindowMs);
      const tokWindowKey = `tok:${dayBucket}`;
      const dayExpiresAt = new Date((dayBucket + 1) * dayWindowMs);
      await AIRateLimitWindow.updateOne(
        { userId: userObjectId, windowKey: tokWindowKey },
        {
          $inc: { count: totalTokens },
          $setOnInsert: { expiresAt: dayExpiresAt },
        },
        { upsert: true }
      ).catch(() => undefined);
    }

    return estimatedCostUsd;
  }

  public static async getUserUsageSummary(
    userId: string | mongoose.Types.ObjectId,
    tier?: AIQuotaTier
  ) {
    const userObjectId = new mongoose.Types.ObjectId(userId.toString());
    const plan = resolveQuotaPlan(tier);
    const now = Date.now();
    const thirtyDaysAgo = new Date(now - 30 * 24 * 60 * 60 * 1000);
    const minWindowKey = `min:${AI_LIMITS.RATE_LIMIT_WINDOW_MS}:${Math.floor(
      now / AI_LIMITS.RATE_LIMIT_WINDOW_MS
    )}`;
    const dayBucket = Math.floor(now / (24 * 60 * 60 * 1000));
    const dayWindowKey = `day:${dayBucket}`;
    const tokWindowKey = `tok:${dayBucket}`;

    const [logs, minWin, dayWin, tokWin, recentFailures] = await Promise.all([
      AIUsageLog.find({
        userId: userObjectId,
        createdAt: { $gte: thirtyDaysAgo },
      })
        .select(
          'inputTokens outputTokens cachedTokens estimatedCostUsd requestType status'
        )
        .lean(),
      AIRateLimitWindow.findOne({
        userId: userObjectId,
        windowKey: minWindowKey,
      }).lean(),
      AIRateLimitWindow.findOne({
        userId: userObjectId,
        windowKey: dayWindowKey,
      }).lean(),
      AIRateLimitWindow.findOne({
        userId: userObjectId,
        windowKey: tokWindowKey,
      }).lean(),
      AIUsageLog.find({
        userId: userObjectId,
        status: { $ne: AIRequestStatus.SUCCESS },
      })
        .sort({ createdAt: -1 })
        .limit(5)
        .select('provider modelName status errorClassification requestType createdAt')
        .lean(),
    ]);

    let totalInputTokens = 0;
    let totalOutputTokens = 0;
    let totalCachedTokens = 0;
    let totalEstimatedCost = new Decimal(0);
    let hasCostData = false;

    for (const log of logs) {
      totalInputTokens += log.inputTokens || 0;
      totalOutputTokens += log.outputTokens || 0;
      totalCachedTokens += log.cachedTokens || 0;
      if (log.estimatedCostUsd) {
        try {
          totalEstimatedCost = totalEstimatedCost.plus(log.estimatedCostUsd);
          hasCostData = true;
        } catch {
          // Ignore malformed historical string
        }
      }
    }

    return {
      plan,
      rateLimits: {
        minuteUsed: minWin?.count ?? 0,
        minuteLimit: plan.maxRequestsPerMinute,
        dayUsed: dayWin?.count ?? 0,
        dayLimit: plan.maxRequestsPerDay,
        dailyTokensUsed: tokWin?.count ?? 0,
        dailyTokensLimit: plan.maxDailyTokens,
      },
      last30Days: {
        totalRequests: logs.length,
        inputTokens: totalInputTokens,
        outputTokens: totalOutputTokens,
        cachedTokens: totalCachedTokens,
        estimatedCostUsd: hasCostData
          ? totalEstimatedCost.toDecimalPlaces(6).toFixed(6)
          : null,
      },
      recentFailures: recentFailures.map((f) => ({
        provider: f.provider,
        modelName: f.modelName,
        status: f.status,
        errorClassification: f.errorClassification ?? null,
        requestType: f.requestType ?? 'CHAT',
        createdAt: f.createdAt,
      })),
    };
  }
}

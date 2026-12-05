/**
 * WealthOS - Sliding-Window Rate Limiter
 * Defines IRateLimiter for shared-store extensibility in multi-instance deployments,
 * with InMemoryRateLimiter for single-instance / development use.
 */

interface RateLimitRecord {
  count: number;
  resetAt: number;
}

export interface RateLimitOptions {
  windowMs: number;
  max: number;
}

export interface RateLimitResult {
  isAllowed: boolean;
  limit: number;
  remaining: number;
  resetInSeconds: number;
}

/**
 * Shared rate-limiter contract. Multi-instance production deployments should provide
 * a shared store (e.g. Redis or MongoDB TTL counter) implementing this interface.
 */
export interface IRateLimiter {
  consume(key: string, options: RateLimitOptions): RateLimitResult;
  reset(key: string): void;
  clear(): void;
}

  export class InMemoryRateLimiter implements IRateLimiter {
  private readonly store = new Map<string, RateLimitRecord>();
  private cleanupInterval: NodeJS.Timeout | null = null;

  private ensureCleanup(): void {
    if(!this.cleanupInterval) {
    this.cleanupInterval = setInterval(() => {
      const now = Date.now();
      for (const [key, record] of this.store.entries()) {
        if (record.resetAt <= now) {
          this.store.delete(key);
        }
      }
    }, 5 * 60 * 1000);

    if (this.cleanupInterval.unref) {
      this.cleanupInterval.unref();
    }
  }
}

  public consume(key: string, options: RateLimitOptions): RateLimitResult {
    this.ensureCleanup();
    const now = Date.now();
    const record = this.store.get(key);

    if (!record || record.resetAt <= now) {
      this.store.set(key, {
        count: 1,
        resetAt: now + options.windowMs,
      });

      return {
        isAllowed: true,
        limit: options.max,
        remaining: Math.max(0, options.max - 1),
        resetInSeconds: Math.ceil(options.windowMs / 1000),
      };
    }

    record.count += 1;
    const remaining = Math.max(0, options.max - record.count);
    const resetInSeconds = Math.max(1, Math.ceil((record.resetAt - now) / 1000));

    return {
      isAllowed: record.count <= options.max,
      limit: options.max,
      remaining,
      resetInSeconds,
    };
  }

    public reset(key: string): void {
      this.store.delete(key);
    }

    public clear(): void {
      this.store.clear();
    }
  }

    export class RateLimiter {
  private static instance: IRateLimiter = new InMemoryRateLimiter();

  public static consume(key: string, options: RateLimitOptions): RateLimitResult {
      return this.instance.consume(key, options);
    }

  public static reset(key: string): void {
      this.instance.reset(key);
    }

  public static clear(): void {
      this.instance.clear();
    }
  }

import type { NextFunction, Request, Response } from 'express';
import { AppError } from './errorHandler.js';

interface WindowBucket {
  timestamps: number[];
}

export class SlidingWindowRateLimiter {
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly buckets = new Map<string, WindowBucket>();
  private cleanupTimer: NodeJS.Timeout | null = null;

  constructor(maxRequests: number, windowMs: number) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
    this.cleanupTimer = setInterval(() => this.prune(), Math.max(windowMs * 2, 30000));
    this.cleanupTimer.unref();
  }

  public check(key: string): { allowed: boolean; retryAfterMs: number; remaining: number } {
    const now = Date.now();
    const cutoff = now - this.windowMs;
    const bucket = this.buckets.get(key) ?? { timestamps: [] };
    bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);

    if (bucket.timestamps.length >= this.maxRequests) {
      const oldest = bucket.timestamps[0];
      const retryAfterMs = Math.max(100, oldest + this.windowMs - now);
      this.buckets.set(key, bucket);
      return { allowed: false, retryAfterMs, remaining: 0 };
    }

    bucket.timestamps.push(now);
    this.buckets.set(key, bucket);
    return {
      allowed: true,
      retryAfterMs: 0,
      remaining: Math.max(0, this.maxRequests - bucket.timestamps.length),
    };
  }

  public reset(): void {
    this.buckets.clear();
  }

  private prune(): void {
    const cutoff = Date.now() - this.windowMs;
    for (const [key, bucket] of this.buckets.entries()) {
      bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);
      if (bucket.timestamps.length === 0) {
        this.buckets.delete(key);
      }
    }
  }
}

// Mandatory requirement: max 5 chat messages per user within 10 seconds
export const chatLimiter = new SlidingWindowRateLimiter(5, 10_000);

// Auth brute-force limiter (relaxed in test mode)
export const authLimiter = new SlidingWindowRateLimiter(30, 60_000);

export function authRateLimitMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (process.env.NODE_ENV === 'test') {
    next();
    return;
  }
  const key = req.ip || 'anonymous';
  const result = authLimiter.check(key);
  if (!result.allowed) {
    const retrySeconds = Math.ceil(result.retryAfterMs / 1000);
    res.setHeader('Retry-After', String(retrySeconds));
    next(
      new AppError(
        429,
        `Too many authentication attempts. Try again in ${retrySeconds}s.`,
        'AUTH_RATE_LIMIT',
      ),
    );
    return;
  }
  next();
}

export function chatRateLimitMiddleware(req: Request, res: Response, next: NextFunction): void {
  const key = req.user?.id || req.ip || 'anonymous';
  const result = chatLimiter.check(key);
  res.setHeader('X-RateLimit-Limit', '5');
  res.setHeader('X-RateLimit-Remaining', String(result.remaining));

  if (!result.allowed) {
    const retrySeconds = Math.ceil(result.retryAfterMs / 1000);
    res.setHeader('Retry-After', String(retrySeconds));
    next(
      new AppError(
        429,
        `Rate limit exceeded: maximum 5 messages per 10 seconds. Try again in ${retrySeconds}s.`,
        'RATE_LIMIT_EXCEEDED',
        { retryAfterMs: result.retryAfterMs },
      ),
    );
    return;
  }
  next();
}

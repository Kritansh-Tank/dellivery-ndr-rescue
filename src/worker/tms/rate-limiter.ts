import { eq } from 'drizzle-orm';
import type { AppDb } from '../db';
import { rateLimitState } from '../db/schema';
import { sha256Hex } from './idempotency';

export interface RateLimitRecord {
  windowStart: number;
  requestCount: number;
  retryAfterUntil: number;
}

export interface RateLimiterStore {
  get(keyHash: string): Promise<RateLimitRecord | null>;
  set(keyHash: string, record: RateLimitRecord): Promise<void>;
}

export class InMemoryRateLimiterStore implements RateLimiterStore {
  private map = new Map<string, RateLimitRecord>();
  async get(keyHash: string): Promise<RateLimitRecord | null> {
    return this.map.get(keyHash) ?? null;
  }
  async set(keyHash: string, record: RateLimitRecord): Promise<void> {
    this.map.set(keyHash, record);
  }
}

export class D1RateLimiterStore implements RateLimiterStore {
  constructor(private db: AppDb) {}
  async get(keyHash: string): Promise<RateLimitRecord | null> {
    const rows = await this.db
      .select()
      .from(rateLimitState)
      .where(eq(rateLimitState.apiKeyHash, keyHash))
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    return {
      windowStart: row.windowStart,
      requestCount: row.requestCount,
      retryAfterUntil: row.retryAfterUntil,
    };
  }
  async set(keyHash: string, record: RateLimitRecord): Promise<void> {
    const nowIso = new Date().toISOString();
    await this.db
      .insert(rateLimitState)
      .values({
        apiKeyHash: keyHash,
        windowStart: record.windowStart,
        requestCount: record.requestCount,
        retryAfterUntil: record.retryAfterUntil,
        updatedAt: nowIso,
      })
      .onConflictDoUpdate({
        target: rateLimitState.apiKeyHash,
        set: {
          windowStart: record.windowStart,
          requestCount: record.requestCount,
          retryAfterUntil: record.retryAfterUntil,
          updatedAt: nowIso,
        },
      });
  }
}

export class RateLimiter {
  private windowMs = 60_000;

  constructor(
    private store: RateLimiterStore,
    private maxRequestsPerMinute = 28,
    private maxWaitMs = 15_000,
    private sleepFn: (ms: number) => Promise<void> = (ms) =>
      new Promise((resolve) => setTimeout(resolve, ms)),
    private nowFn: () => number = () => Date.now()
  ) {}

  async acquire(apiKey: string): Promise<void> {
    const keyHash = (await sha256Hex(apiKey)).slice(0, 24);
    const startWait = this.nowFn();

    while (true) {
      const now = this.nowFn();
      const existing = await this.store.get(keyHash);

      if (existing && existing.retryAfterUntil > now) {
        const waitMs = Math.min(existing.retryAfterUntil - now, this.maxWaitMs);
        if (waitMs > 0 && now - startWait + waitMs <= this.maxWaitMs) {
          await this.sleepFn(waitMs);
          continue;
        }
        break;
      }

      if (existing && existing.retryAfterUntil > 0 && now >= existing.retryAfterUntil) {
        // Cooldown from server Retry-After elapsed; reset window cleanly.
        await this.store.set(keyHash, {
          windowStart: now,
          requestCount: 1,
          retryAfterUntil: 0,
        });
        return;
      }

      if (!existing || now - existing.windowStart >= this.windowMs) {
        await this.store.set(keyHash, {
          windowStart: now,
          requestCount: 1,
          retryAfterUntil: 0,
        });
        return;
      }

      if (existing.requestCount < this.maxRequestsPerMinute) {
        await this.store.set(keyHash, {
          windowStart: existing.windowStart,
          requestCount: existing.requestCount + 1,
          retryAfterUntil: 0,
        });
        return;
      }

      const waitMs = existing.windowStart + this.windowMs - now + 50;
      if (now - startWait + waitMs > this.maxWaitMs) {
        throw new Error(`TMS rate limit window exhausted; retry in ${Math.ceil(waitMs / 1000)}s`);
      }
      await this.sleepFn(Math.max(waitMs, 50));
    }
  }

  async recordRetryAfter(apiKey: string, retryAfterMs: number): Promise<void> {
    const keyHash = (await sha256Hex(apiKey)).slice(0, 24);
    const now = this.nowFn();
    const existing = await this.store.get(keyHash);
    await this.store.set(keyHash, {
      windowStart: existing?.windowStart ?? now,
      requestCount: Math.max(existing?.requestCount ?? 0, this.maxRequestsPerMinute),
      retryAfterUntil: Math.max(existing?.retryAfterUntil ?? 0, now + Math.max(retryAfterMs, 500)),
    });
  }
}


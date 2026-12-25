import { and, eq } from 'drizzle-orm';
import type { AppDb } from '../db';
import { tmsOutbox } from '../db/schema';

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map((v) => canonicalJson(v)).join(',') + ']';
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalJson(obj[k])).join(',') + '}';
}

// Web Crypto SHA-256 — works identically in Cloudflare Workers and Node.js.
export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function buildIdempotencyKey(
  ndrId: string,
  action: string,
  payload: unknown
): Promise<string> {
  const canonical = `${ndrId}:${action}:${canonicalJson(payload)}`;
  const hash = await sha256Hex(canonical);
  return `dlv_${action}_${hash.slice(0, 32)}`;
}

export interface OutboxEntry {
  id: string;
  idempotencyKey: string;
  ndrId: string;
  awb: string;
  action: string;
  endpoint: string;
  payload: string;
  status: 'pending' | 'succeeded' | 'failed';
  attempts: number;
  lastError: string | null;
  responseJson: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OutboxStore {
  getByKey(idempotencyKey: string): Promise<OutboxEntry | null>;
  getSucceededByNdrAction(ndrId: string, action: string): Promise<OutboxEntry | null>;
  createPending(entry: Omit<OutboxEntry, 'status' | 'attempts' | 'lastError' | 'responseJson' | 'createdAt' | 'updatedAt'>): Promise<OutboxEntry>;
  markAttempt(idempotencyKey: string, attempts: number, lastError: string | null): Promise<void>;
  markSucceeded(idempotencyKey: string, attempts: number, responseJson: string): Promise<void>;
  markFailed(idempotencyKey: string, attempts: number, lastError: string): Promise<void>;
}

export class InMemoryOutboxStore implements OutboxStore {
  private entries = new Map<string, OutboxEntry>();

  async getByKey(idempotencyKey: string): Promise<OutboxEntry | null> {
    return this.entries.get(idempotencyKey) ?? null;
  }

  async getSucceededByNdrAction(ndrId: string, action: string): Promise<OutboxEntry | null> {
    for (const entry of this.entries.values()) {
      if (entry.ndrId === ndrId && entry.action === action && entry.status === 'succeeded') {
        return entry;
      }
    }
    return null;
  }

  async createPending(
    entry: Omit<OutboxEntry, 'status' | 'attempts' | 'lastError' | 'responseJson' | 'createdAt' | 'updatedAt'>
  ): Promise<OutboxEntry> {
    const existing = this.entries.get(entry.idempotencyKey);
    if (existing) return existing;
    const now = new Date().toISOString();
    const record: OutboxEntry = {
      ...entry,
      status: 'pending',
      attempts: 0,
      lastError: null,
      responseJson: null,
      createdAt: now,
      updatedAt: now,
    };
    this.entries.set(entry.idempotencyKey, record);
    return record;
  }

  async markAttempt(idempotencyKey: string, attempts: number, lastError: string | null): Promise<void> {
    const existing = this.entries.get(idempotencyKey);
    if (!existing) return;
    existing.attempts = attempts;
    existing.lastError = lastError;
    existing.updatedAt = new Date().toISOString();
  }

  async markSucceeded(idempotencyKey: string, attempts: number, responseJson: string): Promise<void> {
    const existing = this.entries.get(idempotencyKey);
    if (!existing) return;
    existing.status = 'succeeded';
    existing.attempts = attempts;
    existing.responseJson = responseJson;
    existing.lastError = null;
    existing.updatedAt = new Date().toISOString();
  }

  async markFailed(idempotencyKey: string, attempts: number, lastError: string): Promise<void> {
    const existing = this.entries.get(idempotencyKey);
    if (!existing) return;
    existing.status = 'failed';
    existing.attempts = attempts;
    existing.lastError = lastError;
    existing.updatedAt = new Date().toISOString();
  }

  getAll(): OutboxEntry[] {
    return Array.from(this.entries.values());
  }
}

export class D1OutboxStore implements OutboxStore {
  constructor(private db: AppDb) {}

  async getByKey(idempotencyKey: string): Promise<OutboxEntry | null> {
    const rows = await this.db
      .select()
      .from(tmsOutbox)
      .where(eq(tmsOutbox.idempotencyKey, idempotencyKey))
      .limit(1);
    return (rows[0] as OutboxEntry | undefined) ?? null;
  }

  async getSucceededByNdrAction(ndrId: string, action: string): Promise<OutboxEntry | null> {
    const rows = await this.db
      .select()
      .from(tmsOutbox)
      .where(
        and(
          eq(tmsOutbox.ndrId, ndrId),
          eq(tmsOutbox.action, action),
          eq(tmsOutbox.status, 'succeeded')
        )
      )
      .limit(1);
    return (rows[0] as OutboxEntry | undefined) ?? null;
  }

  async createPending(
    entry: Omit<OutboxEntry, 'status' | 'attempts' | 'lastError' | 'responseJson' | 'createdAt' | 'updatedAt'>
  ): Promise<OutboxEntry> {
    const now = new Date().toISOString();
    const record: OutboxEntry = {
      ...entry,
      status: 'pending',
      attempts: 0,
      lastError: null,
      responseJson: null,
      createdAt: now,
      updatedAt: now,
    };
    await this.db
      .insert(tmsOutbox)
      .values(record)
      .onConflictDoNothing({ target: tmsOutbox.idempotencyKey });
    return (await this.getByKey(entry.idempotencyKey)) ?? record;
  }

  async markAttempt(idempotencyKey: string, attempts: number, lastError: string | null): Promise<void> {
    await this.db
      .update(tmsOutbox)
      .set({ attempts, lastError, updatedAt: new Date().toISOString() })
      .where(eq(tmsOutbox.idempotencyKey, idempotencyKey));
  }

  async markSucceeded(idempotencyKey: string, attempts: number, responseJson: string): Promise<void> {
    await this.db
      .update(tmsOutbox)
      .set({
        status: 'succeeded',
        attempts,
        responseJson,
        lastError: null,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(tmsOutbox.idempotencyKey, idempotencyKey));
  }

  async markFailed(idempotencyKey: string, attempts: number, lastError: string): Promise<void> {
    await this.db
      .update(tmsOutbox)
      .set({
        status: 'failed',
        attempts,
        lastError,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(tmsOutbox.idempotencyKey, idempotencyKey));
  }
}


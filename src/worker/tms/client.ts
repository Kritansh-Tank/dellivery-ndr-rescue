import { eq } from 'drizzle-orm';
import type { TmsNdrEvent, DeliverySlot } from '@shared/types';
import type { AppDb } from '../db';
import { pincodeCache } from '../db/schema';
import { createLogger, type AppLogger } from '../safety/logger';
import {
  buildIdempotencyKey,
  InMemoryOutboxStore,
  type OutboxStore,
} from './idempotency';
import { InMemoryRateLimiterStore, RateLimiter } from './rate-limiter';

export interface PincodeInfo {
  pincode: string;
  serviceable: boolean;
  city?: string;
  state?: string;
  raw?: unknown;
}

export interface PincodeCacheStore {
  get(pincode: string): Promise<PincodeInfo | null>;
  set(info: PincodeInfo): Promise<void>;
}

export class InMemoryPincodeCache implements PincodeCacheStore {
  private map = new Map<string, PincodeInfo>();
  async get(pincode: string): Promise<PincodeInfo | null> {
    return this.map.get(pincode) ?? null;
  }
  async set(info: PincodeInfo): Promise<void> {
    this.map.set(info.pincode, info);
  }
}

export class D1PincodeCache implements PincodeCacheStore {
  constructor(private db: AppDb, private ttlMs = 6 * 60 * 60 * 1000) {}

  async get(pincode: string): Promise<PincodeInfo | null> {
    const rows = await this.db
      .select()
      .from(pincodeCache)
      .where(eq(pincodeCache.pincode, pincode))
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    if (Date.now() - Date.parse(row.checkedAt) > this.ttlMs) return null;
    return {
      pincode: row.pincode,
      serviceable: row.serviceable === 1,
      city: row.city ?? undefined,
      state: row.state ?? undefined,
      raw: row.rawJson ? JSON.parse(row.rawJson) : undefined,
    };
  }

  async set(info: PincodeInfo): Promise<void> {
    await this.db
      .insert(pincodeCache)
      .values({
        pincode: info.pincode,
        serviceable: info.serviceable ? 1 : 0,
        city: info.city ?? null,
        state: info.state ?? null,
        rawJson: info.raw ? JSON.stringify(info.raw) : null,
        checkedAt: new Date().toISOString(),
      })
      .onConflictDoUpdate({
        target: pincodeCache.pincode,
        set: {
          serviceable: info.serviceable ? 1 : 0,
          city: info.city ?? null,
          state: info.state ?? null,
          rawJson: info.raw ? JSON.stringify(info.raw) : null,
          checkedAt: new Date().toISOString(),
        },
      });
  }
}

export interface WriteResult {
  idempotencyKey: string;
  deduped: boolean;
  reconciled: boolean;
  attempts: number;
  response: unknown;
}

export interface TmsClientOptions {
  baseUrl: string;
  apiKey: string;
  fetchFn?: typeof fetch;
  rateLimiter?: RateLimiter;
  outbox?: OutboxStore;
  pincodeCache?: PincodeCacheStore;
  logger?: AppLogger;
  maxRetries?: number;
  baseBackoffMs?: number;
  timeoutMs?: number;
  sleepFn?: (ms: number) => Promise<void>;
  onRetry?: (info: { endpoint: string; attempt: number; error: string; idempotencyKey?: string }) => Promise<void> | void;
}

function parseRetryAfterMs(headerVal: string | null): number {
  if (!headerVal) return 2_000;
  const seconds = Number(headerVal);
  if (!Number.isNaN(seconds) && seconds >= 0) {
    return Math.min(seconds * 1000, 15_000);
  }
  const dateMs = Date.parse(headerVal);
  if (!Number.isNaN(dateMs)) {
    return Math.min(Math.max(dateMs - Date.now(), 500), 15_000);
  }
  return 2_000;
}

function extractNdrItems(body: unknown): { items: TmsNdrEvent[]; nextPage: number | null } {
  if (!body || typeof body !== 'object') return { items: [], nextPage: null };
  const rec = body as Record<string, unknown>;
  const rawList =
    Array.isArray(rec.items) ? rec.items
    : Array.isArray(rec.data) ? rec.data
    : Array.isArray(rec.ndrs) ? rec.ndrs
    : Array.isArray(rec.results) ? rec.results
    : Array.isArray(body) ? (body as unknown[])
    : [];
  const nextRaw = rec.next_page ?? rec.nextPage ?? null;
  const nextPage = typeof nextRaw === 'number' ? nextRaw : null;
  return { items: rawList as TmsNdrEvent[], nextPage };
}

export class TmsClient {
  private baseUrl: string;
  private apiKey: string;
  private fetchFn: typeof fetch;
  private rateLimiter: RateLimiter;
  private outbox: OutboxStore;
  private pincodeCache: PincodeCacheStore;
  private logger: AppLogger;
  private maxRetries: number;
  private baseBackoffMs: number;
  private timeoutMs: number;
  private sleepFn: (ms: number) => Promise<void>;
  private onRetry?: TmsClientOptions['onRetry'];

  constructor(opts: TmsClientOptions) {
    this.baseUrl = opts.baseUrl.replace(/\/+$/, '');
    this.apiKey = opts.apiKey;
    this.fetchFn = opts.fetchFn ?? ((input, init) => fetch(input, init));
    this.rateLimiter = opts.rateLimiter ?? new RateLimiter(new InMemoryRateLimiterStore());
    this.outbox = opts.outbox ?? new InMemoryOutboxStore();
    this.pincodeCache = opts.pincodeCache ?? new InMemoryPincodeCache();
    this.logger = opts.logger ?? createLogger('tms-client');
    this.maxRetries = opts.maxRetries ?? 4;
    this.baseBackoffMs = opts.baseBackoffMs ?? 250;
    this.timeoutMs = opts.timeoutMs ?? 8_000;
    this.sleepFn = opts.sleepFn ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.onRetry = opts.onRetry;
  }

  private async requestWithRetry(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
    idempotencyKey?: string
  ): Promise<{ data: unknown; attempts: number }> {
    const url = `${this.baseUrl}${path}`;
    let lastError = 'Unknown error';

    for (let attempt = 1; attempt <= this.maxRetries + 1; attempt++) {
      await this.rateLimiter.acquire(this.apiKey);

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);

      try {
        const headers: Record<string, string> = {
          Authorization: `Bearer ${this.apiKey}`,
          Accept: 'application/json',
        };
        if (body !== undefined) {
          headers['Content-Type'] = 'application/json';
        }
        if (idempotencyKey) {
          headers['Idempotency-Key'] = idempotencyKey;
        }

        const res = await this.fetchFn(url, {
          method,
          headers,
          body: body !== undefined ? JSON.stringify(body) : undefined,
          signal: controller.signal,
        });

        clearTimeout(timer);

        if (res.ok) {
          const text = await res.text();
          let data: unknown = {};
          if (text) {
            try {
              data = JSON.parse(text);
            } catch {
              data = { raw: text };
            }
          }
          return { data, attempts: attempt };
        }

        const errText = await res.text().catch(() => '');
        lastError = `TMS ${method} ${path} failed with ${res.status}: ${errText.slice(0, 200)}`;

        if (res.status === 429 && attempt <= this.maxRetries) {
          const waitMs = parseRetryAfterMs(res.headers.get('Retry-After'));
          await this.rateLimiter.recordRetryAfter(this.apiKey, waitMs);
          this.logger.warn('tms_rate_limited', { path, attempt, waitMs });
          await this.onRetry?.({ endpoint: path, attempt, error: lastError, idempotencyKey });
          await this.sleepFn(waitMs);
          continue;
        }

        if (res.status >= 500 && attempt <= this.maxRetries) {
          const jitter = Math.floor(Math.random() * 120);
          const waitMs = Math.min(this.baseBackoffMs * 2 ** (attempt - 1) + jitter, 5_000);
          this.logger.warn('tms_server_error_retry', { path, status: res.status, attempt, waitMs, idempotencyKey });
          await this.onRetry?.({ endpoint: path, attempt, error: lastError, idempotencyKey });
          await this.sleepFn(waitMs);
          continue;
        }

        throw new Error(lastError);
      } catch (err) {
        clearTimeout(timer);
        const msg = err instanceof Error ? err.message : String(err);
        // Do not retry non-429 4xx HTTP errors we threw explicitly above.
        if (msg.includes('failed with 4') && !msg.includes('failed with 429')) {
          throw err;
        }
        lastError = msg;
        if (attempt <= this.maxRetries) {
          const jitter = Math.floor(Math.random() * 120);
          const waitMs = Math.min(this.baseBackoffMs * 2 ** (attempt - 1) + jitter, 5_000);
          this.logger.warn('tms_network_retry', { path, attempt, waitMs, error: msg, idempotencyKey });
          await this.onRetry?.({ endpoint: path, attempt, error: msg, idempotencyKey });
          await this.sleepFn(waitMs);
          continue;
        }
      }
    }

    throw new Error(lastError);
  }

  async listNdrPage(
    status: 'open' | 'closed' = 'open',
    page = 1,
    perPage = 50
  ): Promise<{ items: TmsNdrEvent[]; nextPage: number | null }> {
    const { data } = await this.requestWithRetry(
      'GET',
      `/v1/ndr?status=${status}&page=${page}&per_page=${perPage}`
    );
    return extractNdrItems(data);
  }

  async fetchAllNdrs(
    status: 'open' | 'closed' = 'open',
    maxPages = 50
  ): Promise<TmsNdrEvent[]> {
    const seen = new Set<string>();
    const all: TmsNdrEvent[] = [];
    let page: number | null = 1;
    let pagesFetched = 0;

    while (page !== null && pagesFetched < maxPages) {
      const result = await this.listNdrPage(status, page, 50);
      for (const item of result.items) {
        if (item.ndr_id && !seen.has(item.ndr_id)) {
          seen.add(item.ndr_id);
          all.push(item);
        }
      }
      pagesFetched++;
      page = result.nextPage;
    }

    return all;
  }

  async getNdrByAwb(awb: string): Promise<TmsNdrEvent | null> {
    const { data } = await this.requestWithRetry('GET', `/v1/ndr?awb=${encodeURIComponent(awb)}`);
    const { items } = extractNdrItems(data);
    if (items.length > 0) {
      return items.find((i) => i.awb === awb) ?? items[0];
    }
    if (data && typeof data === 'object' && 'awb' in data && 'ndr_id' in data) {
      return data as TmsNdrEvent;
    }
    return null;
  }

  async getShipment(awb: string): Promise<Record<string, unknown>> {
    const { data } = await this.requestWithRetry('GET', `/v1/shipments/${encodeURIComponent(awb)}`);
    return (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  }

  async checkPincode(pincode: string): Promise<PincodeInfo> {
    const normalized = pincode.trim();
    if (!/^\d{6}$/.test(normalized)) {
      return { pincode: normalized, serviceable: false };
    }

    const cached = await this.pincodeCache.get(normalized);
    if (cached) return cached;

    try {
      const { data } = await this.requestWithRetry('GET', `/v1/pincodes/${encodeURIComponent(normalized)}`);
      const rec = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
      const serviceable =
        typeof rec.serviceable === 'boolean' ? rec.serviceable
        : typeof rec.deliverable === 'boolean' ? rec.deliverable
        : typeof rec.cod_available === 'boolean' ? rec.cod_available
        : true;
      const info: PincodeInfo = {
        pincode: normalized,
        serviceable,
        city: typeof rec.city === 'string' ? rec.city : undefined,
        state: typeof rec.state === 'string' ? rec.state : undefined,
        raw: rec,
      };
      await this.pincodeCache.set(info);
      return info;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('failed with 404') || msg.includes('failed with 400')) {
        const info: PincodeInfo = { pincode: normalized, serviceable: false };
        await this.pincodeCache.set(info);
        return info;
      }
      throw err;
    }
  }

  async createSandboxNdr(payload: {
    reason_code: string;
    language: string;
    customer_name: string;
  }): Promise<TmsNdrEvent> {
    const { data } = await this.requestWithRetry('POST', '/v1/sandbox/ndr', payload);
    return data as TmsNdrEvent;
  }

  async registerWebhook(url: string): Promise<unknown> {
    const { data } = await this.requestWithRetry('POST', '/v1/webhooks', { url });
    return data;
  }

  private async reconcileFromShipment(
    awb: string,
    action: string,
    payload: Record<string, unknown>
  ): Promise<Record<string, unknown> | null> {
    try {
      const shipment = await this.getShipment(awb);
      const timeline = Array.isArray(shipment.timeline) ? shipment.timeline : [];
      const blob = JSON.stringify(timeline).toLowerCase();
      if (action === 'reattempt' && typeof payload.date === 'string') {
        if (blob.includes('reattempt') && blob.includes(payload.date.toLowerCase())) {
          return shipment;
        }
      }
      if (action === 'address_update' && typeof payload.pincode === 'string') {
        if (blob.includes('address') && blob.includes(payload.pincode)) {
          return shipment;
        }
      }
      if (action === 'prepaid' && (blob.includes('prepaid') || blob.includes('payment'))) {
        return shipment;
      }
      if (action === 'rto' && blob.includes('rto')) {
        return shipment;
      }
      if (action === 'opt_out' && (blob.includes('opt_out') || blob.includes('opt-out') || blob.includes('opted'))) {
        return shipment;
      }
    } catch {
      // Reconciliation is best-effort
    }
    return null;
  }

  private async executeIdempotentWrite(
    ndrId: string,
    awb: string,
    action: string,
    endpoint: string,
    payload: Record<string, unknown>,
    allowReplaceAction = false
  ): Promise<WriteResult> {
    const idempotencyKey = await buildIdempotencyKey(ndrId, action, payload);

    // 1. Exact duplicate check
    const exact = await this.outbox.getByKey(idempotencyKey);
    if (exact && exact.status === 'succeeded') {
      return {
        idempotencyKey,
        deduped: true,
        reconciled: false,
        attempts: exact.attempts,
        response: exact.responseJson ? JSON.parse(exact.responseJson) : {},
      };
    }

    // 2. Prevent conflicting double-booking on same NDR + action (e.g. two reattempts)
    if (!allowReplaceAction) {
      const existingAction = await this.outbox.getSucceededByNdrAction(ndrId, action);
      if (existingAction) {
        this.logger.warn('tms_duplicate_action_blocked', { ndrId, awb, action, existingKey: existingAction.idempotencyKey });
        return {
          idempotencyKey: existingAction.idempotencyKey,
          deduped: true,
          reconciled: false,
          attempts: existingAction.attempts,
          response: existingAction.responseJson ? JSON.parse(existingAction.responseJson) : {},
        };
      }
    }

    // 3. Persist pending outbox row BEFORE calling TMS
    await this.outbox.createPending({
      id: crypto.randomUUID(),
      idempotencyKey,
      ndrId,
      awb,
      action,
      endpoint,
      payload: JSON.stringify(payload),
    });

    try {
      const { data, attempts } = await this.requestWithRetry('POST', endpoint, payload, idempotencyKey);
      await this.outbox.markSucceeded(idempotencyKey, attempts, JSON.stringify(data));
      this.logger.info('tms_write_succeeded', { ndrId, awb, action, idempotencyKey, attempts });
      return {
        idempotencyKey,
        deduped: false,
        reconciled: false,
        attempts,
        response: data,
      };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      await this.outbox.markAttempt(idempotencyKey, this.maxRetries + 1, errMsg);

      // 4. Lost-response reconciliation: check if TMS already committed the write
      const reconciledShipment = await this.reconcileFromShipment(awb, action, payload);
      if (reconciledShipment) {
        await this.outbox.markSucceeded(
          idempotencyKey,
          this.maxRetries + 1,
          JSON.stringify({ reconciled: true, status: reconciledShipment.status })
        );
        this.logger.info('tms_write_reconciled', { ndrId, awb, action, idempotencyKey });
        return {
          idempotencyKey,
          deduped: false,
          reconciled: true,
          attempts: this.maxRetries + 1,
          response: { reconciled: true, status: reconciledShipment.status },
        };
      }

      await this.outbox.markFailed(idempotencyKey, this.maxRetries + 1, errMsg);
      this.logger.error('tms_write_failed', { ndrId, awb, action, idempotencyKey, error: errMsg });
      throw err;
    }
  }

  async scheduleReattempt(
    ndrId: string,
    awb: string,
    payload: { date: string; slot: DeliverySlot; note: string }
  ): Promise<WriteResult> {
    return this.executeIdempotentWrite(
      ndrId,
      awb,
      'reattempt',
      `/v1/shipments/${encodeURIComponent(awb)}/reattempt`,
      payload
    );
  }

  async updateAddress(
    ndrId: string,
    awb: string,
    payload: { line1: string; landmark: string; city: string; pincode: string }
  ): Promise<WriteResult> {
    return this.executeIdempotentWrite(
      ndrId,
      awb,
      'address_update',
      `/v1/shipments/${encodeURIComponent(awb)}/address`,
      payload
    );
  }

  async switchToPrepaid(ndrId: string, awb: string): Promise<WriteResult> {
    return this.executeIdempotentWrite(
      ndrId,
      awb,
      'prepaid',
      `/v1/shipments/${encodeURIComponent(awb)}/payment-mode`,
      { mode: 'prepaid' }
    );
  }

  async confirmRto(ndrId: string, awb: string, reason: string): Promise<WriteResult> {
    return this.executeIdempotentWrite(
      ndrId,
      awb,
      'rto',
      `/v1/shipments/${encodeURIComponent(awb)}/rto`,
      { reason }
    );
  }

  async optOut(ndrId: string, awb: string): Promise<WriteResult> {
    return this.executeIdempotentWrite(
      ndrId,
      awb,
      'opt_out',
      `/v1/shipments/${encodeURIComponent(awb)}/opt-out`,
      {}
    );
  }
}


import { describe, it, expect } from 'vitest';
import {
  InMemoryPincodeCache,
  TmsClient,
} from '../src/worker/tms/client';
import {
  buildIdempotencyKey,
  InMemoryOutboxStore,
} from '../src/worker/tms/idempotency';
import {
  InMemoryRateLimiterStore,
  RateLimiter,
} from '../src/worker/tms/rate-limiter';

describe('TmsClient resilience & idempotency', () => {
  it('generates deterministic Idempotency-Key regardless of key order', async () => {
    const k1 = await buildIdempotencyKey('NDR1', 'reattempt', { slot: 'morning', date: '2026-12-23' });
    const k2 = await buildIdempotencyKey('NDR1', 'reattempt', { date: '2026-12-23', slot: 'morning' });
    expect(k1).toBe(k2);
    expect(k1).toMatch(/^dlv_reattempt_[a-f0-9]{32}$/);
  });

  it('retries 500s with the exact same Idempotency-Key and never double-books', async () => {
    const seenKeys = new Set<string>();
    const commits: Array<{ key: string; body: unknown }> = [];
    let callCount = 0;

    const fakeFetch: typeof fetch = async (_url, init) => {
      callCount++;
      const key = new Headers(init?.headers).get('Idempotency-Key') ?? '';
      if (callCount <= 2) {
        return new Response('Internal Server Error', { status: 500 });
      }
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        commits.push({ key, body: init?.body ? JSON.parse(String(init.body)) : null });
      }
      return new Response(JSON.stringify({ ok: true, idempotent: seenKeys.has(key) }), { status: 200 });
    };

    const outbox = new InMemoryOutboxStore();
    const client = new TmsClient({
      baseUrl: 'https://mock.tms',
      apiKey: 'test-key',
      fetchFn: fakeFetch,
      outbox,
      rateLimiter: new RateLimiter(new InMemoryRateLimiterStore(), 28, 1000, async () => {}),
      sleepFn: async () => {},
      maxRetries: 3,
      baseBackoffMs: 1,
    });

    const r1 = await client.scheduleReattempt('NDR10', 'DLV10', {
      date: '2026-12-24',
      slot: 'evening',
      note: 'test',
    });
    const r2 = await client.scheduleReattempt('NDR10', 'DLV10', {
      date: '2026-12-24',
      slot: 'evening',
      note: 'test',
    });

    expect(r1.deduped).toBe(false);
    expect(r2.deduped).toBe(true);
    expect(commits).toHaveLength(1);
    expect(callCount).toBe(3);
  });

  it('reconciles a lost write response where TMS actually committed the change', async () => {
    const timeline: Array<Record<string, unknown>> = [];
    const fakeFetch: typeof fetch = async (url, init) => {
      const u = String(url);
      if (u.endsWith('/reattempt') && init?.method === 'POST') {
        // Server commits, then drops the HTTP response!
        timeline.push({ event: 'reattempt_scheduled', date: '2026-12-25', slot: 'morning' });
        throw new TypeError('network connection lost');
      }
      if (u.includes('/v1/shipments/DLV99')) {
        return new Response(JSON.stringify({ status: 'rescheduled', timeline }), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    };

    const client = new TmsClient({
      baseUrl: 'https://mock.tms',
      apiKey: 'test-key',
      fetchFn: fakeFetch,
      outbox: new InMemoryOutboxStore(),
      rateLimiter: new RateLimiter(new InMemoryRateLimiterStore(), 28, 1000, async () => {}),
      sleepFn: async () => {},
      maxRetries: 2,
      baseBackoffMs: 1,
    });

    const res = await client.scheduleReattempt('NDR99', 'DLV99', {
      date: '2026-12-25',
      slot: 'morning',
      note: 'lost response test',
    });

    expect(res.reconciled).toBe(true);
    expect(timeline.length).toBeGreaterThanOrEqual(1);
  });

  it('paginates through all NDR pages until next_page is null and dedupes', async () => {
    const fakeFetch: typeof fetch = async (url) => {
      const u = new URL(String(url));
      const page = Number(u.searchParams.get('page'));
      if (page === 1) {
        return new Response(
          JSON.stringify({ items: [{ ndr_id: 'N1', awb: 'A1' }, { ndr_id: 'N2', awb: 'A2' }], next_page: 2 }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({ items: [{ ndr_id: 'N2', awb: 'A2' }, { ndr_id: 'N3', awb: 'A3' }], next_page: null }),
        { status: 200 }
      );
    };

    const client = new TmsClient({
      baseUrl: 'https://mock.tms',
      apiKey: 'test-key',
      fetchFn: fakeFetch,
      rateLimiter: new RateLimiter(new InMemoryRateLimiterStore(), 28, 1000, async () => {}),
      sleepFn: async () => {},
    });

    const ndrs = await client.fetchAllNdrs('open');
    expect(ndrs.map((n) => n.ndr_id)).toEqual(['N1', 'N2', 'N3']);
  });

  it('honors 429 Retry-After and caches pincode lookups', async () => {
    let pincodeHits = 0;
    const sleeps: number[] = [];

    const fakeFetch: typeof fetch = async () => {
      pincodeHits++;
      if (pincodeHits === 1) {
        return new Response('Too Many Requests', { status: 429, headers: { 'Retry-After': '1' } });
      }
      return new Response(JSON.stringify({ serviceable: true, city: 'Bengaluru' }), { status: 200 });
    };

    const client = new TmsClient({
      baseUrl: 'https://mock.tms',
      apiKey: 'test-key',
      fetchFn: fakeFetch,
      pincodeCache: new InMemoryPincodeCache(),
      rateLimiter: new RateLimiter(new InMemoryRateLimiterStore(), 28, 5000, async (ms) => {
        sleeps.push(ms);
      }),
      sleepFn: async (ms) => {
        sleeps.push(ms);
      },
      maxRetries: 2,
    });

    const first = await client.checkPincode('560038');
    const second = await client.checkPincode('560038');
    expect(first.serviceable).toBe(true);
    expect(second.serviceable).toBe(true);
    expect(pincodeHits).toBe(2); // 1 x 429 + 1 x 200; second check served from cache!
    expect(sleeps.some((ms) => ms >= 1000)).toBe(true);
  });
});


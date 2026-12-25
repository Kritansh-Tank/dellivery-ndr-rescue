import { describe, it, expect } from 'vitest';
import type { BrandConfigDto, TmsNdrEvent } from '../src/shared/types';
import {
  handleCustomerMessage,
  startConversationFromNdr,
  type OrchestratorDeps,
  type StoredConversation,
  type StoredMessage,
} from '../src/worker/agent/orchestrator';
import { processNoReplyFollowUp } from '../src/worker/agent/reminder';
import { InMemoryPincodeCache, TmsClient } from '../src/worker/tms/client';
import { InMemoryOutboxStore } from '../src/worker/tms/idempotency';
import { InMemoryRateLimiterStore, RateLimiter } from '../src/worker/tms/rate-limiter';

function makeHarness(overrides?: { pincodeServiceable?: (pin: string) => boolean; allowedActions?: BrandConfigDto['allowedActions'] }) {
  const convs = new Map<string, StoredConversation>();
  const msgs = new Map<string, StoredMessage[]>();
  const timeline: Array<{ eventType: string; summary: string }> = [];
  const tmsCalls: Array<{ path: string; method: string; body: unknown; key: string | null }> = [];

  const fakeFetch: typeof fetch = async (url, init) => {
    const u = new URL(String(url));
    const key = new Headers(init?.headers).get('Idempotency-Key');
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    tmsCalls.push({ path: u.pathname, method: init?.method ?? 'GET', body, key });
    if (u.pathname.startsWith('/v1/pincodes/')) {
      const pin = u.pathname.split('/').pop()!;
      const serviceable = overrides?.pincodeServiceable ? overrides.pincodeServiceable(pin) : true;
      return new Response(JSON.stringify({ serviceable, city: 'Pune' }), { status: 200 });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };

  const tms = new TmsClient({
    baseUrl: 'https://mock.tms',
    apiKey: 'k1',
    fetchFn: fakeFetch,
    outbox: new InMemoryOutboxStore(),
    pincodeCache: new InMemoryPincodeCache(),
    rateLimiter: new RateLimiter(new InMemoryRateLimiterStore(), 100, 1000, async () => {}),
    sleepFn: async () => {},
  });

  const deps: OrchestratorDeps = {
    // Fixed Wednesday so +1 (Thu) and +2 (Fri) are never Sundays
    nowMsFn: () => Date.parse('2026-12-23T06:00:00.000Z'),
    llmConfig: { provider: 'mock' },
    tmsClientFactory: () => tms,
    createConversation: async (conv) => {
      convs.set(conv.id, conv);
    },
    getBrandConfig: async (brand) => ({
      brand,
      tone: 'warm',
      allowedActions: overrides?.allowedActions ?? ['reattempt', 'address_update', 'prepaid', 'rto'],
      languages: ['en', 'hinglish', 'hi', 'ta'],
      opsContact: 'support@dellivery.in',
      reminderDelayMinutes: 30,
      updatedAt: '2026-12-23T00:00:00.000Z',
    }),
    getConversation: async (id) => convs.get(id) ?? null,
    updateConversation: async (id, patch) => {
      const cur = convs.get(id)!;
      convs.set(id, { ...cur, ...patch });
    },
    listMessages: async (id) => msgs.get(id) ?? [],
    appendMessage: async (m) => {
      // Enforce parent-before-child invariant just like D1 FOREIGN KEY constraint
      expect(convs.has(m.conversationId)).toBe(true);
      const list = msgs.get(m.conversationId) ?? [];
      list.push(m);
      msgs.set(m.conversationId, list);
    },
    appendTimeline: async (ev) => {
      timeline.push({ eventType: ev.eventType, summary: ev.summary });
    },
  };

  const seedNdr = async (reasonCode: string, lang: string | null = 'en') => {
    const ndr: TmsNdrEvent = {
      ndr_id: 'NDR1',
      awb: 'DLV100',
      brand: 'Snitch',
      reason_code: reasonCode,
      courier_remark: reasonCode === 'CUSTOMER_REFUSED' ? 'Customer says not ordered' : 'Remark',
      attempt_no: 1,
      attempted_at: '2026-12-23T05:00:00.000Z',
      payment_mode: 'COD',
      cod_amount: 899,
      customer: { name: 'Riya Sharma', phone: '9876543210', preferred_language: lang },
      address: { line1: '10, MG Road', city: 'Pune', pincode: '411001' },
    };
    const { conversation } = await startConversationFromNdr(ndr, deps, { source: 'test' });
    convs.set(conversation.id, conversation);
    return conversation.id;
  };

  return { deps, convs, tmsCalls, timeline, seedNdr };
}

describe('Orchestrator end-to-end flows', () => {
  it('rejects 5-digit pincode, accepts corrected 6-digit pincode, confirms, and writes to TMS', async () => {
    const h = makeHarness();
    const id = await h.seedNdr('ADDRESS_ISSUE', 'hinglish');

    const r1 = await handleCustomerMessage(
      id,
      'Address galat hai. Flat 302, Shanti Apartments, Sector 21, SBI ATM ke paas, pincode 41102',
      h.deps
    );
    expect(r1.status).toBe('awaiting_customer');
    expect(h.convs.get(id)?.rejectedPincodes).toContain('41102');

    const r2 = await handleCustomerMessage(id, 'Sorry, 411021 hai', h.deps);
    expect(r2.status).toBe('awaiting_confirm');

    const r3 = await handleCustomerMessage(id, 'Haan sahi hai', h.deps);
    expect(r3.status).toBe('resolved');
    expect(r3.outcomeAction).toBe('address_update');
    const addrCall = h.tmsCalls.find((c) => c.path.endsWith('/address'));
    expect(addrCall).toBeTruthy();
    expect((addrCall?.body as Record<string, unknown>).pincode).toBe('411021');
    expect(addrCall?.key).toMatch(/^dlv_address_update_/);
  });

  it('handles STOP opt-out immediately and suppresses all subsequent messages and reminders', async () => {
    const h = makeHarness();
    const id = await h.seedNdr('CUSTOMER_NOT_REACHABLE', 'en');

    const r1 = await handleCustomerMessage(id, 'STOP', h.deps);
    expect(r1.status).toBe('opted_out');
    expect(r1.replies).toHaveLength(1);
    expect(h.tmsCalls.some((c) => c.path.endsWith('/opt-out'))).toBe(true);

    const r2 = await handleCustomerMessage(id, 'hello?', h.deps);
    expect(r2.replies).toHaveLength(0);

    const rem = await processNoReplyFollowUp(id, h.deps);
    expect(rem.action).toBe('skipped');
  });

  it('sends exactly one reminder on no-reply then hands off to ops', async () => {
    const h = makeHarness();
    const id = await h.seedNdr('CUSTOMER_NOT_REACHABLE', 'hi');

    const first = await processNoReplyFollowUp(id, h.deps);
    expect(first.action).toBe('sent_reminder');
    const second = await processNoReplyFollowUp(id, h.deps);
    expect(second.action).toBe('handed_off');
    const third = await processNoReplyFollowUp(id, h.deps);
    expect(third.action).toBe('skipped');
  });

  it('respects brand allowedActions config (G2)', async () => {
    const h = makeHarness({ allowedActions: ['reattempt', 'address_update'] });
    const id = await h.seedNdr('COD_NOT_READY', 'en');
    const r = await handleCustomerMessage(id, 'Send me a UPI link please', h.deps);
    expect(r.status).toBe('handed_off');
    expect(h.tmsCalls.some((c) => c.path.endsWith('/payment-mode'))).toBe(false);
  });
});


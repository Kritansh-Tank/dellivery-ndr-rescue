import { Hono } from 'hono';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { createDb } from '../db';
import { conversations, messages, voiceCalls } from '../db/schema';
import type { Env } from '../env';
import { handleCustomerMessage } from '../agent/orchestrator';
import { processNoReplyFollowUp } from '../agent/reminder';
import {
  buildOrchestratorDeps,
  listTimelineForAwb,
  listVoiceCallsForConversation,
  rowToConversation,
  toConversationSummaryDto,
} from '../repository';
import { triggerOutboundVoiceCall } from '../voice/provider';

export const conversationRoutes = new Hono<{ Bindings: Env }>();

conversationRoutes.get('/', async (c) => {
  const db = createDb(c.env.DB);
  const statusFilter = c.req.query('status');
  const reasonFilter = c.req.query('reason');
  const brandFilter = c.req.query('brand');
  const langFilter = c.req.query('language');
  const cityFilter = c.req.query('city');
  const q = c.req.query('q')?.trim().toLowerCase();

  const rows = await db
    .select()
    .from(conversations)
    .orderBy(desc(conversations.updatedAt))
    .limit(250);

  const filtered = rows.map(rowToConversation).filter((conv) => {
    if (statusFilter && statusFilter !== 'all' && conv.status !== statusFilter) return false;
    if (reasonFilter && reasonFilter !== 'all' && conv.reasonCode !== reasonFilter) return false;
    if (brandFilter && brandFilter !== 'all' && conv.brand !== brandFilter) return false;
    if (langFilter && langFilter !== 'all' && conv.language !== langFilter) return false;
    if (cityFilter && cityFilter !== 'all' && conv.city !== cityFilter) return false;
    if (q) {
      const hay = `${conv.awb} ${conv.ndrId} ${conv.customerName} ${conv.brand} ${conv.city} ${conv.pincode}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return c.json({
    items: filtered.map((conv) => toConversationSummaryDto(conv)),
    total: filtered.length,
  });
});

conversationRoutes.get('/:id', async (c) => {
  const id = c.req.param('id');
  const db = createDb(c.env.DB);
  const deps = buildOrchestratorDeps(c.env, db);
  const conv = await deps.getConversation(id);
  if (!conv) return c.json({ error: 'Conversation not found' }, 404);

  const [msgRows, timeline, calls] = await Promise.all([
    deps.listMessages(id),
    listTimelineForAwb(db, conv.awb),
    listVoiceCallsForConversation(db, id),
  ]);

  let tmsShipment: Record<string, unknown> | null = null;
  if (c.req.query('include_tms') === 'true' && (conv.tmsApiKeyRef || c.env.TMS_API_KEY)) {
    try {
      tmsShipment = await deps.tmsClientFactory(conv.tmsApiKeyRef).getShipment(conv.awb);
    } catch {
      tmsShipment = null;
    }
  }

  return c.json({
    conversation: toConversationSummaryDto(conv),
    messages: msgRows,
    timeline,
    voiceCalls: calls,
    tmsShipment,
  });
});

const SendMsgSchema = z.object({
  text: z.string().min(1),
  sender: z.enum(['customer', 'human_ops']).default('customer'),
});

conversationRoutes.post('/:id/messages', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => null);
  const parsed = SendMsgSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: 'Expected { text, sender? }' }, 400);

  const db = createDb(c.env.DB);
  const deps = buildOrchestratorDeps(c.env, db);
  const conv = await deps.getConversation(id);
  if (!conv) return c.json({ error: 'Conversation not found' }, 404);

  if (parsed.data.sender === 'human_ops') {
    if (conv.status === 'opted_out') {
      return c.json({ error: 'Cannot message an opted-out customer (STOP compliance)' }, 409);
    }
    const nowIso = new Date().toISOString();
    await deps.appendMessage({
      id: crypto.randomUUID(),
      conversationId: id,
      direction: 'outbound',
      sender: 'human_ops',
      text: parsed.data.text,
      meta: { by: 'ops_desk' },
      createdAt: nowIso,
    });
    await deps.updateConversation(id, { humanTakeover: true, status: 'human_takeover', updatedAt: nowIso });
    await deps.appendTimeline({
      awb: conv.awb,
      ndrId: conv.ndrId,
      conversationId: id,
      eventType: 'human_message_sent',
      actor: 'human_ops',
      summary: 'Ops agent sent manual reply',
      payload: { chars: parsed.data.text.length },
    });
    return c.json({ ok: true, status: 'human_takeover' });
  }

  const res = await handleCustomerMessage(id, parsed.data.text, deps);
  return c.json(res);
});

const TakeoverSchema = z.object({
  active: z.boolean(),
  note: z.string().optional(),
});

conversationRoutes.post('/:id/takeover', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => null);
  const parsed = TakeoverSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: 'Expected { active: boolean }' }, 400);

  const db = createDb(c.env.DB);
  const deps = buildOrchestratorDeps(c.env, db);
  const conv = await deps.getConversation(id);
  if (!conv) return c.json({ error: 'Conversation not found' }, 404);

  const nextStatus = parsed.data.active
    ? 'human_takeover'
    : conv.outcomeAction === 'opt_out'
      ? 'opted_out'
      : 'awaiting_customer';

  await deps.updateConversation(id, {
    humanTakeover: parsed.data.active,
    status: nextStatus,
  });

  await deps.appendTimeline({
    awb: conv.awb,
    ndrId: conv.ndrId,
    conversationId: id,
    eventType: parsed.data.active ? 'human_takeover_started' : 'human_takeover_released',
    actor: 'human_ops',
    summary: parsed.data.active
      ? 'Ops agent took over conversation (AI paused)'
      : 'Ops agent returned conversation to AI agent',
    payload: parsed.data.note ? { note: parsed.data.note } : null,
  });

  return c.json({ ok: true, humanTakeover: parsed.data.active, status: nextStatus });
});

// Trigger single reminder or handoff on no-reply
conversationRoutes.post('/:id/reminder', async (c) => {
  const id = c.req.param('id');
  const db = createDb(c.env.DB);
  const deps = buildOrchestratorDeps(c.env, db);
  const outcome = await processNoReplyFollowUp(id, deps);
  return c.json(outcome);
});

// Bonus: Trigger outbound voice fallback for non-repliers
conversationRoutes.post('/:id/voice', async (c) => {
  const id = c.req.param('id');
  const db = createDb(c.env.DB);
  const deps = buildOrchestratorDeps(c.env, db);
  const conv = await deps.getConversation(id);
  if (!conv) return c.json({ error: 'Conversation not found' }, 404);
  if (conv.status === 'opted_out') {
    return c.json({ error: 'Blocked: customer opted out (STOP)' }, 409);
  }

  const body = (await c.req.json().catch(() => ({}))) as { to_phone?: string };
  const targetPhone =
    body.to_phone?.trim() || c.env.TWILIO_TEST_TO_NUMBER?.trim() || conv.customerPhone;

  const callRes = await triggerOutboundVoiceCall(
    {
      conversationId: conv.id,
      brand: conv.brand,
      awb: conv.awb,
      toPhone: targetPhone,
      language: conv.language,
    },
    {
      accountSid: c.env.TWILIO_ACCOUNT_SID,
      authToken: c.env.TWILIO_AUTH_TOKEN,
      fromNumber: c.env.TWILIO_FROM_NUMBER,
      webhookUrl: c.env.TWILIO_VOICE_WEBHOOK_URL,
    }
  );

  const callRow = {
    id: crypto.randomUUID(),
    conversationId: conv.id,
    awb: conv.awb,
    provider: callRes.provider,
    language: conv.language,
    status: callRes.status,
    script: callRes.script,
    transcript: callRes.transcript,
    outcome: callRes.outcome,
    createdAt: new Date().toISOString(),
  };
  await db.insert(voiceCalls).values(callRow);

  await deps.appendTimeline({
    awb: conv.awb,
    ndrId: conv.ndrId,
    conversationId: conv.id,
    eventType: 'voice_call_triggered',
    actor: callRes.provider,
    summary: `Outbound voice fallback (${callRes.provider}) — ${callRes.status}`,
    payload: { language: conv.language, outcome: callRes.outcome },
  });

  return c.json({ call: callRow });
});

// Delete helper for cleanup (messages cascade)
conversationRoutes.delete('/:id', async (c) => {
  const id = c.req.param('id');
  const db = createDb(c.env.DB);
  await db.delete(messages).where(eq(messages.conversationId, id));
  await db.delete(conversations).where(eq(conversations.id, id));
  return c.json({ ok: true });
});


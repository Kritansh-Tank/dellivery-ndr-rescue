import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import type { TmsNdrEvent } from '@shared/types';
import { createDb } from '../db';
import { conversations } from '../db/schema';
import type { Env } from '../env';
import { startConversationFromNdr } from '../agent/orchestrator';
import { buildOrchestratorDeps } from '../repository';

export const webhookRoutes = new Hono<{ Bindings: Env }>();

webhookRoutes.post('/tms', async (c) => {
  const body = (await c.req.json().catch(() => null)) as
    | { event?: string; data?: TmsNdrEvent }
    | TmsNdrEvent
    | null;
  if (!body) {
    return c.json({ error: 'Invalid JSON payload' }, 400);
  }

  const ndr: TmsNdrEvent = 'data' in body && body.data ? body.data : (body as TmsNdrEvent);
  if (!ndr.ndr_id || !ndr.awb) {
    return c.json({ error: 'Missing ndr_id or awb in webhook payload' }, 400);
  }

  const db = createDb(c.env.DB);
  // Dedupe webhook deliveries (TMS can redeliver ndr.created)
  const existing = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(eq(conversations.ndrId, ndr.ndr_id))
    .limit(1);

  if (existing.length > 0) {
    return c.json({ status: 'duplicate_ignored', conversation_id: existing[0].id });
  }

  const deps = buildOrchestratorDeps(c.env, db);
  const { conversation } = await startConversationFromNdr(ndr, deps, { source: 'webhook' });

  return c.json({ status: 'ingested', conversation_id: conversation.id }, 201);
});


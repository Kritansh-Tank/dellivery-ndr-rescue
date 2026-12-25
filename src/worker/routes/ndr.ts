import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { createDb } from '../db';
import { conversations } from '../db/schema';
import type { Env } from '../env';
import { startConversationFromNdr } from '../agent/orchestrator';
import { buildOrchestratorDeps } from '../repository';

export const ndrRoutes = new Hono<{ Bindings: Env }>();

const SyncSchema = z.object({
  max_pages: z.number().int().min(1).max(40).optional(),
  limit: z.number().int().min(1).max(100).optional(),
});

const SandboxNdrSchema = z.object({
  reason_code: z
    .enum([
      'CUSTOMER_NOT_REACHABLE',
      'ADDRESS_ISSUE',
      'FUTURE_DELIVERY_REQUESTED',
      'CUSTOMER_REFUSED',
      'COD_NOT_READY',
    ])
    .default('CUSTOMER_NOT_REACHABLE'),
  language: z.enum(['en', 'hi', 'ta']).default('en'),
  customer_name: z.string().min(1).default('Aarav Mehta'),
});

// Paginated TMS poller (handles dropped webhooks safely)
ndrRoutes.post('/sync', async (c) => {
  if (!c.env.TMS_API_KEY) {
    return c.json({ error: 'TMS_API_KEY is not configured in Worker secrets' }, 400);
  }
  const body = await c.req.json().catch(() => ({}));
  const parsed = SyncSchema.safeParse(body);
  const maxPages = parsed.success ? (parsed.data.max_pages ?? 2) : 2;
  const limit = parsed.success ? (parsed.data.limit ?? 25) : 25;

  const db = createDb(c.env.DB);
  const deps = buildOrchestratorDeps(c.env, db);
  const tms = deps.tmsClientFactory();
  const ndrs = await tms.fetchAllNdrs('open', maxPages);

  let created = 0;
  let skipped = 0;

  for (const ndr of ndrs.slice(0, limit)) {
    const existing = await db
      .select({ id: conversations.id })
      .from(conversations)
      .where(eq(conversations.ndrId, ndr.ndr_id))
      .limit(1);
    if (existing.length > 0) {
      skipped++;
      continue;
    }
    await startConversationFromNdr(ndr, deps, { source: 'sync' });
    created++;
  }

  return c.json({
    fetched: ndrs.length,
    created,
    skipped,
  });
});

// Convenience endpoint to mint a fresh NDR in the TMS sandbox for live demos
ndrRoutes.post('/sandbox', async (c) => {
  if (!c.env.TMS_API_KEY) {
    return c.json({ error: 'TMS_API_KEY is not configured in Worker secrets' }, 400);
  }
  const body = await c.req.json().catch(() => ({}));
  const parsed = SandboxNdrSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid sandbox NDR payload' }, 400);
  }

  const db = createDb(c.env.DB);
  const deps = buildOrchestratorDeps(c.env, db);
  const tms = deps.tmsClientFactory();
  const ndr = await tms.createSandboxNdr(parsed.data);

  const { conversation, openingMessage } = await startConversationFromNdr(ndr, deps, {
    source: 'sandbox',
  });

  return c.json(
    {
      conversation_id: conversation.id,
      awb: conversation.awb,
      ndr_id: conversation.ndrId,
      opening_message: openingMessage,
    },
    201
  );
});


import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { inArray } from 'drizzle-orm';
import { createDb } from './db';
import { conversations } from './db/schema';
import type { Env } from './env';
import { processNoReplyFollowUp } from './agent/reminder';
import { buildOrchestratorDeps } from './repository';
import { createLogger } from './safety/logger';
import { brandRoutes } from './routes/brands';
import { conversationRoutes } from './routes/conversations';
import { evalRoutes } from './routes/eval';
import { metaRoutes } from './routes/meta';
import { ndrRoutes } from './routes/ndr';
import { voiceRoutes } from './routes/voice';
import { webhookRoutes } from './routes/webhooks';

const app = new Hono<{ Bindings: Env }>();

app.use('/api/*', cors());

app.onError((err, c) => {
  const logger = createLogger('http');
  logger.error('unhandled_error', { path: c.req.path, error: err.message });
  return c.json({ error: 'Internal server error' }, 500);
});

app.route('/api', metaRoutes);
app.route('/api/eval', evalRoutes);
app.route('/api/webhooks', webhookRoutes);
app.route('/api/ndr', ndrRoutes);
app.route('/api/conversations', conversationRoutes);
app.route('/api/brands', brandRoutes);
app.route('/api/voice', voiceRoutes);

// Static assets & SPA fallback for non-/api routes
app.all('*', async (c) => {
  return c.env.ASSETS.fetch(c.req.raw);
});

// Scheduled Cloudflare Cron Trigger: enforce single-reminder sweep then hand off to ops
async function runReminderSweep(env: Env): Promise<void> {
  const logger = createLogger('cron');
  const db = createDb(env.DB);
  const deps = buildOrchestratorDeps(env, db);
  const staleRows = await db
    .select()
    .from(conversations)
    .where(inArray(conversations.status, ['awaiting_customer', 'awaiting_confirm']))
    .limit(50);

  const nowMs = Date.now();
  let reminded = 0;
  let handedOff = 0;

  for (const row of staleRows) {
    if (row.humanTakeover === 1 || row.source === 'eval') continue;
    const brandCfg = await deps.getBrandConfig(row.brand);
    const delayMs = brandCfg.reminderDelayMinutes * 60_000;
    const ageMs = nowMs - Date.parse(row.reminderSentAt ?? row.updatedAt);
    if (ageMs < delayMs) continue;

    const res = await processNoReplyFollowUp(row.id, deps);
    if (res.action === 'sent_reminder') reminded++;
    if (res.action === 'handed_off') handedOff++;
  }

  logger.info('reminder_sweep_done', { checked: staleRows.length, reminded, handedOff });
}

export default {
  fetch: app.fetch,
  scheduled: (_event: ScheduledController, env: Env, ctx: ExecutionContext) => {
    ctx.waitUntil(runReminderSweep(env));
  },
};


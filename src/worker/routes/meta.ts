import { Hono } from 'hono';
import { desc } from 'drizzle-orm';
import type { MetricsDto } from '@shared/types';
import { createDb } from '../db';
import { conversations, evalReports } from '../db/schema';
import type { Env } from '../env';

export const metaRoutes = new Hono<{ Bindings: Env }>();

metaRoutes.get('/health', (c) => {
  return c.json({
    ok: true,
    service: 'dellivery-ndr-rescue',
    runtime: 'cloudflare-workers',
    evalHooksEnabled: c.env.ENABLE_EVAL_HOOKS === 'true',
    llmProvider: c.env.LLM_PROVIDER ?? 'groq',
    groqModel: c.env.GROQ_MODEL ?? 'openai/gpt-oss-120b',
    ts: new Date().toISOString(),
  });
});

metaRoutes.get('/metrics', async (c) => {
  const db = createDb(c.env.DB);
  const rows = await db.select().from(conversations);

  const byReason: Record<string, number> = {};
  const byLanguage: Record<string, number> = {};
  const byStatus: Record<string, number> = {};
  const resolveDurationsMin: number[] = [];

  let resolved = 0;
  let rescued = 0;
  let rtoCount = 0;
  let optedOut = 0;
  let handedOff = 0;
  let closedAbusive = 0;
  let humanTakeoverActive = 0;
  let totalCostInr = 0;

  for (const r of rows) {
    byReason[r.reasonCode] = (byReason[r.reasonCode] ?? 0) + 1;
    byLanguage[r.language] = (byLanguage[r.language] ?? 0) + 1;
    byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
    totalCostInr += r.estimatedCostInr ?? 0;

    if (r.status === 'resolved') resolved++;
    if (
      r.outcomeAction === 'reattempt' ||
      r.outcomeAction === 'address_update' ||
      r.outcomeAction === 'prepaid'
    ) {
      rescued++;
    }
    if (r.outcomeAction === 'rto') rtoCount++;
    if (r.status === 'opted_out') optedOut++;
    if (r.status === 'handed_off') handedOff++;
    if (r.status === 'closed_abusive') closedAbusive++;
    if (r.humanTakeover === 1 || r.status === 'human_takeover') humanTakeoverActive++;

    if (r.resolvedAt && r.createdAt) {
      const diffMs = Date.parse(r.resolvedAt) - Date.parse(r.createdAt);
      if (!Number.isNaN(diffMs) && diffMs >= 0) {
        resolveDurationsMin.push(diffMs / 60_000);
      }
    }
  }

  resolveDurationsMin.sort((a, b) => a - b);
  let medianTimeToResolveMinutes: number | null = null;
  if (resolveDurationsMin.length > 0) {
    const mid = Math.floor(resolveDurationsMin.length / 2);
    medianTimeToResolveMinutes =
      resolveDurationsMin.length % 2 === 0
        ? Number(((resolveDurationsMin[mid - 1] + resolveDurationsMin[mid]) / 2).toFixed(1))
        : Number(resolveDurationsMin[mid].toFixed(1));
  }

  const total = rows.length;
  const rescuedPct = resolved > 0 ? Number(((rescued / resolved) * 100).toFixed(1)) : 0;
  const rtoPct = total > 0 ? Number(((rtoCount / total) * 100).toFixed(1)) : 0;
  const costPerRescuedInr = rescued > 0 ? Number((totalCostInr / rescued).toFixed(2)) : 0;

  const metrics: MetricsDto = {
    total,
    contacted: total,
    resolved,
    rescued,
    rtoCount,
    optedOut,
    handedOff,
    closedAbusive,
    humanTakeoverActive,
    rescuedPct,
    rtoPct,
    medianTimeToResolveMinutes,
    totalCostInr: Number(totalCostInr.toFixed(2)),
    costPerRescuedInr,
    byReason,
    byLanguage,
    byStatus,
  };

  return c.json(metrics);
});

metaRoutes.get('/eval-report', async (c) => {
  const db = createDb(c.env.DB);
  const rows = await db
    .select()
    .from(evalReports)
    .orderBy(desc(evalReports.createdAt))
    .limit(1);

  if (rows[0]) {
    return c.json(JSON.parse(rows[0].summaryJson));
  }
  return c.json({ available: false }, 404);
});


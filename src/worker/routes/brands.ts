import { Hono } from 'hono';
import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { createDb } from '../db';
import { brandConfigs } from '../db/schema';
import type { Env } from '../env';

export const brandRoutes = new Hono<{ Bindings: Env }>();

const BrandPatchSchema = z.object({
  tone: z.enum(['warm', 'concise', 'formal']),
  allowedActions: z.array(z.enum(['reattempt', 'address_update', 'prepaid', 'rto'])).min(1),
  languages: z.array(z.enum(['en', 'hinglish', 'hi', 'ta'])).min(1),
  opsContact: z.string().min(3),
  reminderDelayMinutes: z.number().int().min(5).max(240),
});

brandRoutes.get('/', async (c) => {
  const db = createDb(c.env.DB);
  const rows = await db.select().from(brandConfigs).orderBy(asc(brandConfigs.brand));
  return c.json({
    items: rows.map((r) => ({
      brand: r.brand,
      tone: r.tone,
      allowedActions: JSON.parse(r.allowedActions),
      languages: JSON.parse(r.languages),
      opsContact: r.opsContact,
      reminderDelayMinutes: r.reminderDelayMinutes,
      updatedAt: r.updatedAt,
    })),
  });
});

brandRoutes.put('/:brand', async (c) => {
  const brand = decodeURIComponent(c.req.param('brand'));
  const body = await c.req.json().catch(() => null);
  const parsed = BrandPatchSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid brand config payload', details: parsed.error.flatten() }, 400);
  }

  const db = createDb(c.env.DB);
  const nowIso = new Date().toISOString();
  const payload = {
    brand,
    tone: parsed.data.tone,
    allowedActions: JSON.stringify(parsed.data.allowedActions),
    languages: JSON.stringify(parsed.data.languages),
    opsContact: parsed.data.opsContact,
    reminderDelayMinutes: parsed.data.reminderDelayMinutes,
    updatedAt: nowIso,
  };

  await db
    .insert(brandConfigs)
    .values(payload)
    .onConflictDoUpdate({
      target: brandConfigs.brand,
      set: payload,
    });

  return c.json({
    brand,
    ...parsed.data,
    updatedAt: nowIso,
  });
});


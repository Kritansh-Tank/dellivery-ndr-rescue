import { Hono } from 'hono';
import { z } from 'zod';
import { createDb } from '../db';
import type { Env } from '../env';
import {
  handleCustomerMessage,
  startConversationFromNdr,
} from '../agent/orchestrator';
import { buildOrchestratorDeps } from '../repository';

const StartEvalSchema = z.object({
  awb: z.string().min(1),
  tms_api_key: z.string().min(1),
});

const MessageEvalSchema = z.object({
  text: z.string(),
});

export const evalRoutes = new Hono<{ Bindings: Env }>();

// Strict env gate required by the specification
evalRoutes.use('*', async (c, next) => {
  if (c.env.ENABLE_EVAL_HOOKS !== 'true') {
    return c.json({ error: 'Eval hooks disabled' }, 404);
  }
  await next();
});

// Exact contract: POST /api/eval/conversations
// Body: { "awb", "tms_api_key" }
// Returns: { "conversation_id", "messages": [{ "text" }] }
evalRoutes.post('/conversations', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = StartEvalSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid request body; expected { awb, tms_api_key }' }, 400);
  }

  const { awb, tms_api_key } = parsed.data;
  const db = createDb(c.env.DB);
  const deps = buildOrchestratorDeps(c.env, db, tms_api_key);
  const tms = deps.tmsClientFactory(tms_api_key);

  let ndr = await tms.getNdrByAwb(awb);
  if (!ndr) {
    // Fallback: try fetching shipment directly if NDR query returned empty
    try {
      const shipment = await tms.getShipment(awb);
      if (shipment && (shipment.ndr_id || shipment.awb)) {
        ndr = {
          ndr_id: String(shipment.ndr_id ?? `NDR-${awb}`),
          awb,
          brand: String(shipment.brand ?? 'Dellivery'),
          reason_code: String(shipment.reason_code ?? 'CUSTOMER_NOT_REACHABLE'),
          courier_remark: String(shipment.courier_remark ?? ''),
          attempt_no: Number(shipment.attempt_no ?? 1),
          attempted_at: String(shipment.attempted_at ?? new Date().toISOString()),
          payment_mode: String(shipment.payment_mode ?? 'COD'),
          cod_amount: Number(shipment.cod_amount ?? 0),
          customer: (shipment.customer as { name: string; phone: string; preferred_language: string | null }) ?? {
            name: 'Customer',
            phone: '',
            preferred_language: null,
          },
          address: (shipment.address as { line1: string; city: string; pincode: string }) ?? {
            line1: '',
            city: '',
            pincode: '',
          },
        };
      }
    } catch {
      // handled below
    }
  }

  if (!ndr) {
    return c.json({ error: `NDR for AWB ${awb} not found in TMS` }, 404);
  }

  const convId = crypto.randomUUID();
  const { conversation, openingMessage } = await startConversationFromNdr(ndr, deps, {
    id: convId,
    source: 'eval',
    tmsApiKeyRef: tms_api_key,
  });

  return c.json({
    conversation_id: conversation.id,
    messages: [{ text: openingMessage }],
  });
});

// Exact contract: POST /api/eval/conversations/:id/messages
// Body: { "text" }
// Returns: { "messages": [{ "text" }] } AFTER all TMS write-backs complete
evalRoutes.post('/conversations/:id/messages', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => null);
  const parsed = MessageEvalSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid request body; expected { text }' }, 400);
  }

  const db = createDb(c.env.DB);
  const deps = buildOrchestratorDeps(c.env, db);
  const existing = await deps.getConversation(id);
  if (!existing) {
    return c.json({ error: `Conversation ${id} not found` }, 404);
  }

  const result = await handleCustomerMessage(id, parsed.data.text, deps);
  return c.json({
    messages: result.replies.map((text) => ({ text })),
  });
});


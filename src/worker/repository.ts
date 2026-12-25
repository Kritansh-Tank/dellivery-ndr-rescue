import { asc, desc, eq } from 'drizzle-orm';
import type {
  BrandAction,
  BrandConfigDto,
  ConversationStatus,
  ConversationSummaryDto,
  SupportedLanguage,
  TimelineEventDto,
} from '@shared/types';
import { createDb, type AppDb } from './db';
import {
  brandConfigs,
  conversations,
  messages,
  timelineEvents,
  voiceCalls,
} from './db/schema';
import type { Env } from './env';
import type {
  OrchestratorDeps,
  StoredConversation,
  StoredMessage,
} from './agent/orchestrator';
import { createLogger } from './safety/logger';
import { maskPhone, redactObject } from './safety/pii';
import { D1PincodeCache, TmsClient } from './tms/client';
import { D1OutboxStore } from './tms/idempotency';
import { D1RateLimiterStore, RateLimiter } from './tms/rate-limiter';

const DEFAULT_ALLOWED_ACTIONS: BrandAction[] = ['reattempt', 'address_update', 'prepaid', 'rto'];
const DEFAULT_LANGUAGES: SupportedLanguage[] = ['en', 'hinglish', 'hi', 'ta'];

export function rowToConversation(row: typeof conversations.$inferSelect): StoredConversation {
  return {
    id: row.id,
    ndrId: row.ndrId,
    awb: row.awb,
    brand: row.brand,
    reasonCode: row.reasonCode,
    courierRemark: row.courierRemark,
    attemptNo: row.attemptNo,
    attemptedAt: row.attemptedAt,
    codAmount: row.codAmount,
    city: row.city,
    pincode: row.pincode,
    itemSummary: row.itemSummary,
    customerName: row.customerName,
    customerPhone: row.customerPhone,
    addressLine1: row.addressLine1,
    language: (row.language as SupportedLanguage) || 'en',
    status: (row.status as ConversationStatus) || 'awaiting_customer',
    outcomeAction: row.outcomeAction,
    outcomePayload: row.outcomePayload ? JSON.parse(row.outcomePayload) : null,
    pendingConfirmation: row.pendingConfirmation ? JSON.parse(row.pendingConfirmation) : null,
    rejectedPincodes: row.rejectedPincodes ? JSON.parse(row.rejectedPincodes) : [],
    reminderSentAt: row.reminderSentAt,
    humanTakeover: row.humanTakeover === 1,
    tmsApiKeyRef: row.tmsApiKeyRef,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    estimatedCostInr: row.estimatedCostInr,
    source: row.source,
    createdAt: row.createdAt,
    resolvedAt: row.resolvedAt,
    updatedAt: row.updatedAt,
  };
}

export function toConversationSummaryDto(
  c: StoredConversation,
  lastMessagePreview?: string
): ConversationSummaryDto {
  return {
    id: c.id,
    ndrId: c.ndrId,
    awb: c.awb,
    brand: c.brand,
    reasonCode: c.reasonCode,
    courierRemark: c.courierRemark,
    attemptNo: c.attemptNo,
    codAmount: c.codAmount,
    city: c.city,
    pincode: c.pincode,
    customerName: c.customerName,
    maskedPhone: maskPhone(c.customerPhone),
    language: c.language,
    status: c.status,
    outcomeAction: c.outcomeAction,
    outcomePayload: c.outcomePayload,
    reminderSentAt: c.reminderSentAt,
    humanTakeover: c.humanTakeover,
    inputTokens: c.inputTokens,
    outputTokens: c.outputTokens,
    estimatedCostInr: c.estimatedCostInr,
    source: c.source,
    createdAt: c.createdAt,
    resolvedAt: c.resolvedAt,
    updatedAt: c.updatedAt,
    lastMessagePreview,
  };
}

export async function insertConversationRecord(
  db: AppDb,
  conv: StoredConversation
): Promise<void> {
  await db.insert(conversations).values({
    id: conv.id,
    ndrId: conv.ndrId,
    awb: conv.awb,
    brand: conv.brand,
    reasonCode: conv.reasonCode,
    courierRemark: conv.courierRemark,
    attemptNo: conv.attemptNo,
    attemptedAt: conv.attemptedAt,
    codAmount: conv.codAmount,
    city: conv.city,
    pincode: conv.pincode,
    itemSummary: conv.itemSummary,
    customerName: conv.customerName,
    customerPhone: conv.customerPhone,
    addressLine1: conv.addressLine1,
    language: conv.language,
    status: conv.status,
    outcomeAction: conv.outcomeAction,
    outcomePayload: conv.outcomePayload ? JSON.stringify(conv.outcomePayload) : null,
    pendingConfirmation: conv.pendingConfirmation
      ? JSON.stringify(conv.pendingConfirmation)
      : null,
    rejectedPincodes: JSON.stringify(conv.rejectedPincodes),
    reminderSentAt: conv.reminderSentAt,
    humanTakeover: conv.humanTakeover ? 1 : 0,
    tmsApiKeyRef: conv.tmsApiKeyRef,
    inputTokens: conv.inputTokens,
    outputTokens: conv.outputTokens,
    estimatedCostInr: conv.estimatedCostInr,
    source: conv.source,
    createdAt: conv.createdAt,
    resolvedAt: conv.resolvedAt,
    updatedAt: conv.updatedAt,
  });
}

export function buildOrchestratorDeps(
  env: Env,
  dbInput?: AppDb,
  defaultApiKeyOverride?: string | null
): OrchestratorDeps {
  const db = dbInput ?? createDb(env.DB);
  const logger = createLogger('worker');
  const rateLimiter = new RateLimiter(new D1RateLimiterStore(db), 28, 12_000);
  const outbox = new D1OutboxStore(db);
  const pincodeCache = new D1PincodeCache(db);

  const fallbackModels = (env.GROQ_FALLBACK_MODELS ?? 'openai/gpt-oss-20b')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return {
    logger,
    llmConfig: {
      provider: env.LLM_PROVIDER === 'mock' ? 'mock' : 'groq',
      apiKey: env.GROQ_API_KEY,
      baseUrl: env.GROQ_BASE_URL ?? 'https://api.groq.com/openai/v1',
      primaryModel: env.GROQ_MODEL ?? 'openai/gpt-oss-120b',
      fallbackModels,
    },
    tmsClientFactory: (apiKeyOverride) => {
      const apiKey = apiKeyOverride || defaultApiKeyOverride || env.TMS_API_KEY || '';
      return new TmsClient({
        baseUrl: env.TMS_BASE_URL || 'https://d2fx6o52qv8n2b.cloudfront.net',
        apiKey,
        rateLimiter,
        outbox,
        pincodeCache,
        logger,
        maxRetries: 4,
        baseBackoffMs: 250,
        timeoutMs: 8_000,
      });
    },
    async getBrandConfig(brand: string): Promise<BrandConfigDto> {
      const rows = await db
        .select()
        .from(brandConfigs)
        .where(eq(brandConfigs.brand, brand))
        .limit(1);
      const row = rows[0];
      if (!row) {
        return {
          brand,
          tone: 'warm',
          allowedActions: DEFAULT_ALLOWED_ACTIONS,
          languages: DEFAULT_LANGUAGES,
          opsContact: env.DEFAULT_OPS_CONTACT ?? 'support@dellivery.in / +91-124-400-0100',
          reminderDelayMinutes: 30,
          updatedAt: new Date().toISOString(),
        };
      }
      return {
        brand: row.brand,
        tone: (row.tone as BrandConfigDto['tone']) || 'warm',
        allowedActions: JSON.parse(row.allowedActions) as BrandAction[],
        languages: JSON.parse(row.languages) as SupportedLanguage[],
        opsContact: row.opsContact,
        reminderDelayMinutes: row.reminderDelayMinutes,
        updatedAt: row.updatedAt,
      };
    },
    async createConversation(conv: StoredConversation): Promise<void> {
      await insertConversationRecord(db, conv);
    },
    async getConversation(id: string): Promise<StoredConversation | null> {
      const rows = await db
        .select()
        .from(conversations)
        .where(eq(conversations.id, id))
        .limit(1);
      return rows[0] ? rowToConversation(rows[0]) : null;
    },
    async updateConversation(id: string, patch: Partial<StoredConversation>): Promise<void> {
      const setObj: Record<string, unknown> = {};
      if (patch.language !== undefined) setObj.language = patch.language;
      if (patch.status !== undefined) setObj.status = patch.status;
      if (patch.outcomeAction !== undefined) setObj.outcomeAction = patch.outcomeAction;
      if (patch.outcomePayload !== undefined) {
        setObj.outcomePayload = patch.outcomePayload
          ? JSON.stringify(patch.outcomePayload)
          : null;
      }
      if (patch.pendingConfirmation !== undefined) {
        setObj.pendingConfirmation = patch.pendingConfirmation
          ? JSON.stringify(patch.pendingConfirmation)
          : null;
      }
      if (patch.rejectedPincodes !== undefined) {
        setObj.rejectedPincodes = JSON.stringify(patch.rejectedPincodes);
      }
      if (patch.reminderSentAt !== undefined) setObj.reminderSentAt = patch.reminderSentAt;
      if (patch.humanTakeover !== undefined) setObj.humanTakeover = patch.humanTakeover ? 1 : 0;
      if (patch.inputTokens !== undefined) setObj.inputTokens = patch.inputTokens;
      if (patch.outputTokens !== undefined) setObj.outputTokens = patch.outputTokens;
      if (patch.estimatedCostInr !== undefined) setObj.estimatedCostInr = patch.estimatedCostInr;
      if (patch.resolvedAt !== undefined) setObj.resolvedAt = patch.resolvedAt;
      setObj.updatedAt = patch.updatedAt ?? new Date().toISOString();

      await db.update(conversations).set(setObj).where(eq(conversations.id, id));
    },
    async listMessages(conversationId: string): Promise<StoredMessage[]> {
      const rows = await db
        .select()
        .from(messages)
        .where(eq(messages.conversationId, conversationId))
        .orderBy(asc(messages.createdAt));
      return rows.map((r) => ({
        id: r.id,
        conversationId: r.conversationId,
        direction: r.direction as 'inbound' | 'outbound',
        sender: r.sender as StoredMessage['sender'],
        text: r.text,
        meta: r.meta ? JSON.parse(r.meta) : null,
        createdAt: r.createdAt,
      }));
    },
    async appendMessage(msg: StoredMessage): Promise<void> {
      await db.insert(messages).values({
        id: msg.id,
        conversationId: msg.conversationId,
        direction: msg.direction,
        sender: msg.sender,
        text: msg.text,
        meta: msg.meta ? JSON.stringify(msg.meta) : null,
        createdAt: msg.createdAt,
      });
    },
    async appendTimeline(ev): Promise<void> {
      await db.insert(timelineEvents).values({
        id: crypto.randomUUID(),
        awb: ev.awb,
        ndrId: ev.ndrId ?? null,
        conversationId: ev.conversationId ?? null,
        eventType: ev.eventType,
        actor: ev.actor,
        summary: ev.summary,
        payload: ev.payload ? JSON.stringify(redactObject(ev.payload)) : null,
        createdAt: new Date().toISOString(),
      });
    },
  };
}

export async function listTimelineForAwb(
  db: AppDb,
  awb: string
): Promise<TimelineEventDto[]> {
  const rows = await db
    .select()
    .from(timelineEvents)
    .where(eq(timelineEvents.awb, awb))
    .orderBy(desc(timelineEvents.createdAt));
  return rows.map((r) => ({
    id: r.id,
    awb: r.awb,
    ndrId: r.ndrId,
    conversationId: r.conversationId,
    eventType: r.eventType,
    actor: r.actor,
    summary: r.summary,
    payload: r.payload ? JSON.parse(r.payload) : null,
    createdAt: r.createdAt,
  }));
}

export async function listVoiceCallsForConversation(db: AppDb, conversationId: string) {
  return db
    .select()
    .from(voiceCalls)
    .where(eq(voiceCalls.conversationId, conversationId))
    .orderBy(desc(voiceCalls.createdAt));
}


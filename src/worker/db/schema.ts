import { sqliteTable, text, integer, real, uniqueIndex, index } from 'drizzle-orm/sqlite-core';

export const brandConfigs = sqliteTable('brand_configs', {
  brand: text('brand').primaryKey(),
  tone: text('tone').notNull().default('warm'),
  allowedActions: text('allowed_actions').notNull().default('["reattempt","address_update","prepaid","rto"]'),
  languages: text('languages').notNull().default('["en","hinglish","hi","ta"]'),
  opsContact: text('ops_contact').notNull().default('support@dellivery.in / +91-124-400-0100'),
  reminderDelayMinutes: integer('reminder_delay_minutes').notNull().default(30),
  updatedAt: text('updated_at').notNull(),
});

export const conversations = sqliteTable(
  'conversations',
  {
    id: text('id').primaryKey(),
    ndrId: text('ndr_id').notNull(),
    awb: text('awb').notNull(),
    brand: text('brand').notNull(),
    reasonCode: text('reason_code').notNull(),
    courierRemark: text('courier_remark').notNull().default(''),
    attemptNo: integer('attempt_no').notNull().default(1),
    attemptedAt: text('attempted_at'),
    codAmount: integer('cod_amount').notNull().default(0),
    city: text('city').notNull().default(''),
    pincode: text('pincode').notNull().default(''),
    itemSummary: text('item_summary').notNull().default('Order'),
    customerName: text('customer_name').notNull().default('Customer'),
    // Never passed into LLM prompts or written to logs
    customerPhone: text('customer_phone').notNull().default(''),
    addressLine1: text('address_line1').notNull().default(''),
    language: text('language').notNull().default('en'),
    status: text('status').notNull().default('awaiting_customer'),
    outcomeAction: text('outcome_action'),
    outcomePayload: text('outcome_payload'),
    pendingConfirmation: text('pending_confirmation'),
    rejectedPincodes: text('rejected_pincodes').notNull().default('[]'),
    reminderSentAt: text('reminder_sent_at'),
    humanTakeover: integer('human_takeover').notNull().default(0),
    // Per-session eval TMS key; never exposed in API responses or logs
    tmsApiKeyRef: text('tms_api_key_ref'),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    estimatedCostInr: real('estimated_cost_inr').notNull().default(0),
    source: text('source').notNull().default('sync'),
    createdAt: text('created_at').notNull(),
    resolvedAt: text('resolved_at'),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    awbIdx: index('idx_conversations_awb').on(table.awb),
    ndrIdIdx: index('idx_conversations_ndr_id').on(table.ndrId),
    statusIdx: index('idx_conversations_status').on(table.status),
  })
);

export const messages = sqliteTable(
  'messages',
  {
    id: text('id').primaryKey(),
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    direction: text('direction').notNull(), // inbound | outbound
    sender: text('sender').notNull(), // customer | agent | human_ops | system
    text: text('text').notNull(),
    meta: text('meta'),
    createdAt: text('created_at').notNull(),
  },
  (table) => ({
    convIdx: index('idx_messages_conv_id').on(table.conversationId),
  })
);

export const timelineEvents = sqliteTable(
  'timeline_events',
  {
    id: text('id').primaryKey(),
    awb: text('awb').notNull(),
    ndrId: text('ndr_id'),
    conversationId: text('conversation_id'),
    eventType: text('event_type').notNull(),
    actor: text('actor').notNull(),
    summary: text('summary').notNull(),
    payload: text('payload'),
    createdAt: text('created_at').notNull(),
  },
  (table) => ({
    awbIdx: index('idx_timeline_awb').on(table.awb),
    convIdx: index('idx_timeline_conv').on(table.conversationId),
  })
);

export const tmsOutbox = sqliteTable(
  'tms_outbox',
  {
    id: text('id').primaryKey(),
    idempotencyKey: text('idempotency_key').notNull(),
    ndrId: text('ndr_id').notNull(),
    awb: text('awb').notNull(),
    action: text('action').notNull(),
    endpoint: text('endpoint').notNull(),
    payload: text('payload').notNull(),
    status: text('status').notNull().default('pending'), // pending | succeeded | failed
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    responseJson: text('response_json'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => ({
    idemUnique: uniqueIndex('idx_outbox_idempotency_key').on(table.idempotencyKey),
    ndrActionIdx: index('idx_outbox_ndr_action').on(table.ndrId, table.action),
  })
);

export const pincodeCache = sqliteTable('pincode_cache', {
  pincode: text('pincode').primaryKey(),
  serviceable: integer('serviceable').notNull(),
  city: text('city'),
  state: text('state'),
  rawJson: text('raw_json'),
  checkedAt: text('checked_at').notNull(),
});

export const rateLimitState = sqliteTable('rate_limit_state', {
  apiKeyHash: text('api_key_hash').primaryKey(),
  windowStart: integer('window_start').notNull(),
  requestCount: integer('request_count').notNull().default(0),
  retryAfterUntil: integer('retry_after_until').notNull().default(0),
  updatedAt: text('updated_at').notNull(),
});

export const voiceCalls = sqliteTable(
  'voice_calls',
  {
    id: text('id').primaryKey(),
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    awb: text('awb').notNull(),
    provider: text('provider').notNull(),
    language: text('language').notNull(),
    status: text('status').notNull(),
    script: text('script').notNull(),
    transcript: text('transcript').notNull(),
    outcome: text('outcome'),
    createdAt: text('created_at').notNull(),
  },
  (table) => ({
    convIdx: index('idx_voice_conv_id').on(table.conversationId),
  })
);

export const evalReports = sqliteTable('eval_reports', {
  id: text('id').primaryKey(),
  summaryJson: text('summary_json').notNull(),
  createdAt: text('created_at').notNull(),
});


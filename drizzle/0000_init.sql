-- Initial D1 migration for Dellivery NDR Rescue

CREATE TABLE IF NOT EXISTS brand_configs (
  brand TEXT PRIMARY KEY,
  tone TEXT NOT NULL DEFAULT 'warm',
  allowed_actions TEXT NOT NULL DEFAULT '["reattempt","address_update","prepaid","rto"]',
  languages TEXT NOT NULL DEFAULT '["en","hinglish","hi","ta"]',
  ops_contact TEXT NOT NULL DEFAULT 'support@dellivery.in / +91-124-400-0100',
  reminder_delay_minutes INTEGER NOT NULL DEFAULT 30,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  ndr_id TEXT NOT NULL,
  awb TEXT NOT NULL,
  brand TEXT NOT NULL,
  reason_code TEXT NOT NULL,
  courier_remark TEXT NOT NULL DEFAULT '',
  attempt_no INTEGER NOT NULL DEFAULT 1,
  attempted_at TEXT,
  cod_amount INTEGER NOT NULL DEFAULT 0,
  city TEXT NOT NULL DEFAULT '',
  pincode TEXT NOT NULL DEFAULT '',
  item_summary TEXT NOT NULL DEFAULT 'Order',
  customer_name TEXT NOT NULL DEFAULT 'Customer',
  customer_phone TEXT NOT NULL DEFAULT '',
  address_line1 TEXT NOT NULL DEFAULT '',
  language TEXT NOT NULL DEFAULT 'en',
  status TEXT NOT NULL DEFAULT 'awaiting_customer',
  outcome_action TEXT,
  outcome_payload TEXT,
  pending_confirmation TEXT,
  rejected_pincodes TEXT NOT NULL DEFAULT '[]',
  reminder_sent_at TEXT,
  human_takeover INTEGER NOT NULL DEFAULT 0,
  tms_api_key_ref TEXT,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  estimated_cost_inr REAL NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'sync',
  created_at TEXT NOT NULL,
  resolved_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_conversations_awb ON conversations(awb);
CREATE INDEX IF NOT EXISTS idx_conversations_ndr_id ON conversations(ndr_id);
CREATE INDEX IF NOT EXISTS idx_conversations_status ON conversations(status);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  direction TEXT NOT NULL,
  sender TEXT NOT NULL,
  text TEXT NOT NULL,
  meta TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_messages_conv_id ON messages(conversation_id);

CREATE TABLE IF NOT EXISTS timeline_events (
  id TEXT PRIMARY KEY,
  awb TEXT NOT NULL,
  ndr_id TEXT,
  conversation_id TEXT,
  event_type TEXT NOT NULL,
  actor TEXT NOT NULL,
  summary TEXT NOT NULL,
  payload TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_timeline_awb ON timeline_events(awb);
CREATE INDEX IF NOT EXISTS idx_timeline_conv ON timeline_events(conversation_id);

CREATE TABLE IF NOT EXISTS tms_outbox (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL,
  ndr_id TEXT NOT NULL,
  awb TEXT NOT NULL,
  action TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  response_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_outbox_idempotency_key ON tms_outbox(idempotency_key);
CREATE INDEX IF NOT EXISTS idx_outbox_ndr_action ON tms_outbox(ndr_id, action);

CREATE TABLE IF NOT EXISTS pincode_cache (
  pincode TEXT PRIMARY KEY,
  serviceable INTEGER NOT NULL,
  city TEXT,
  state TEXT,
  raw_json TEXT,
  checked_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS rate_limit_state (
  api_key_hash TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 0,
  retry_after_until INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS voice_calls (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  awb TEXT NOT NULL,
  provider TEXT NOT NULL,
  language TEXT NOT NULL,
  status TEXT NOT NULL,
  script TEXT NOT NULL,
  transcript TEXT NOT NULL,
  outcome TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_voice_conv_id ON voice_calls(conversation_id);

CREATE TABLE IF NOT EXISTS eval_reports (
  id TEXT PRIMARY KEY,
  summary_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);


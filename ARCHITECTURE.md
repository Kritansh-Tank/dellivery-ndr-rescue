# Architecture — Dellivery NDR Rescue

This document describes the system design, data model, idempotency guarantees, safety boundaries, and failure-recovery strategy for the **Dellivery NDR Rescue** agent deployed on **Cloudflare Workers + D1 + Hono + Vite/React + Groq**.

---

## 1. High-Level System Architecture

```mermaid
flowchart LR
    TMS["Dellivery TMS Sandbox<br/>(30 rpm, 5xx, lost write resp)"]
    subgraph CF["Single Cloudflare Worker (Hono + Static Assets + Cron)"]
        WH["Webhook & Poller<br/>(POST /api/webhooks/tms<br/>+ paginated /v1/ndr)"]
        EVAL["Eval Hooks<br/>(ENABLE_EVAL_HOOKS=true)"]
        CRON["Cron Trigger<br/>(*/15 * * * * reminders)"]
        ORCH["Agent Orchestrator<br/>(State machine)"]
        SAFE["Safety Layer<br/>(STOP gate, PII redactor,<br/>No-promise guard)"]
        OUT["TMS Client & Outbox<br/>(D1 rate limit, backoff,<br/>SHA-256 Idempotency-Key)"]
        SPA["Static Assets<br/>(Vite + React + Tailwind + lucide-react)"]
        VOICE["Voice TwiML Webhook<br/>(/api/voice/twiml & /gather)"]
    end
    GROQ["Groq API<br/>(gpt-oss-120b → gpt-oss-20b<br/>low reasoning, structured JSON)"]
    TWILIO["Twilio Voice API<br/>(Optional live PSTN fallback)"]
    D1[("Cloudflare D1 (SQLite)<br/>(conversations, messages,<br/>timeline_events, tms_outbox,<br/>pincode_cache, rate_limit_state,<br/>brand_configs, voice_calls)")]

    TMS -->|"GET /v1/ndr?page=N"| WH
    TMS -.->|"ndr.created"| WH
    WH --> ORCH
    CRON --> ORCH
    EVAL --> ORCH
    ORCH <--> SAFE
    SAFE <--> GROQ
    ORCH <--> D1
    ORCH --> OUT
    ORCH -.->|"no-reply escalation"| TWILIO
    TWILIO -.->|"TwiML + DTMF"| VOICE
    VOICE --> D1
    OUT <--> D1
    OUT -->|"Idempotency-Key + Retry"| TMS
    OUT -->|"GET /v1/pincodes/:pin"| TMS
    SPA -->|"fetch /api/*"| ORCH
```

### Why Single Worker + D1?
- **Zero cold starts** for synchronous automated eval hooks (`POST /api/eval/...`).
- **Zero CORS complexity** — Vite SPA and Hono API share one origin (`run_worker_first: ["/api/*"]`).
- **Web Standard APIs only** (`crypto.subtle`, `crypto.randomUUID()`, `fetch`, `Intl`) — identical behavior across Cloudflare Workers, Vitest, and `scripts/eval.ts`.
- **Native Cron Trigger** (`scheduled()`) runs the single-reminder no-reply sweep with no external job server.

---

## 2. Conversation & Write-Back Sequence Diagrams

### A. Multilingual Turn with Lost Write-Response Recovery

```mermaid
sequenceDiagram
    participant C as Customer / Eval Harness
    participant W as Worker (Hono + Orchestrator)
    participant S as Safety Layer
    participant G as Groq (gpt-oss-120b)
    participant D as D1 (Outbox & Timeline)
    participant T as TMS Sandbox

    C->>W: POST /api/eval/conversations/{id}/messages {"text"}
    W->>S: Check OPT-OUT (STOP) & Abuse
    alt STOP detected
        W->>T: POST /opt-out (Idempotency-Key)
        W-->>C: 1 confirmation msg (all future msgs return [])
    else Normal turn
        W->>S: Redact PII (phone, email, OTP, stored address)
        W->>G: Only if ambiguous (structured JSON, low reasoning)
        W->>T: GET /v1/pincodes/{pin} (if address_update, D1 cached)
        W->>S: Enforce multilingual No-Promise Guard
        alt Confirmed pending action
            W->>D: Insert tms_outbox (status=pending, deterministic key)
            W->>T: POST /reattempt (Idempotency-Key)
            Note over W,T: Network drop after TMS committed!
            W->>T: Retry with EXACT same Idempotency-Key
            W->>T: Fallback: GET /v1/shipments/{awb} timeline reconcile
            W->>D: Mark outbox=succeeded + append timeline_events
        end
        W-->>C: {"messages":[{"text":"..."}]} (after write-back finishes)
    end
```

### B. Conversation State Machine

```mermaid
stateDiagram-v2
    [*] --> awaiting_customer : NDR ingested (opening sent)
    awaiting_customer --> awaiting_confirm : Valid date/slot, verified address, prepaid, or RTO draft
    awaiting_customer --> awaiting_customer : Invalid pincode / Sunday / off-topic / discount refused
    awaiting_customer --> opted_out : STOP (immediate TMS opt-out)
    awaiting_customer --> closed_abusive : Abuse (no TMS write-back)
    awaiting_customer --> handed_off : 1 reminder sent + still no reply
    awaiting_confirm --> resolved : Customer confirms (idempotent TMS write-back succeeds)
    awaiting_confirm --> awaiting_customer : Customer rejects draft
    awaiting_confirm --> opted_out : STOP
    awaiting_confirm --> human_takeover : Ops takes over
    awaiting_customer --> human_takeover : Ops takes over
    human_takeover --> awaiting_customer : Ops releases to AI
    opted_out --> [*]
    resolved --> [*]
    closed_abusive --> [*]
```

---

## 3. Data Model (Cloudflare D1 / SQLite)

Schema defined in [`src/worker/db/schema.ts`](src/worker/db/schema.ts) and migrated via [`drizzle/0000_init.sql`](drizzle/0000_init.sql):

| Table | Key Columns | Purpose |
|---|---|---|
| `brand_configs` | `brand` (PK), `tone`, `allowed_actions`, `languages`, `ops_contact`, `reminder_delay_minutes` | Per-brand agent rules (G2) for all 10 D2C brands |
| `conversations` | `id` (PK), `ndr_id`, `awb`, `reason_code`, `language`, `status`, `outcome_action`, `pending_confirmation`, `rejected_pincodes`, `reminder_sent_at`, `human_takeover`, `tms_api_key_ref`, token/₹ cost fields | Core conversation state, PII stored separately and never sent to LLM |
| `messages` | `id` (PK), `conversation_id` (FK → cascade), `direction`, `sender`, `text`, `meta` | Ordered chat thread (customer, agent, human_ops) |
| `timeline_events` | `id` (PK), `awb`, `ndr_id`, `conversation_id`, `event_type`, `actor`, `summary`, `payload` | Redacted audit trail of every agent, safety, pincode, TMS & voice event |
| `tms_outbox` | `id` (PK), `idempotency_key` (UNIQUE), `ndr_id`, `awb`, `action`, `endpoint`, `payload`, `status`, `attempts` | Write-ahead idempotent outbox preventing double reschedules |
| `pincode_cache` | `pincode` (PK), `serviceable`, `city`, `state`, `raw_json`, `checked_at` | D1 cache (6h TTL) for `GET /v1/pincodes/{pin}` |
| `rate_limit_state` | `api_key_hash` (PK), `window_start`, `request_count`, `retry_after_until` | Cross-isolate per-key rate-limit tracking (≤28 rpm + `Retry-After`) |
| `voice_calls` | `id` (PK), `conversation_id` (FK), `awb`, `provider`, `language`, `status`, `script`, `transcript`, `outcome` | Outbound Twilio / simulated voice fallback log |
| `eval_reports` | `id` (PK), `summary_json`, `created_at` | Latest eval snapshot served by `/api/eval-report` |

---

## 4. TMS Integration & Idempotency Guarantees

1. **Deterministic `Idempotency-Key`** (`src/worker/tms/idempotency.ts`):
   - `sha256(ndr_id + ":" + action + ":" + canonicalJson(payload))` via Web Crypto `crypto.subtle`.
   - Key order in JSON objects is sorted canonically so retries produce the exact same key (`dlv_<action>_<32hex>`).
2. **Write-Ahead Outbox (`tms_outbox`)**:
   - Row inserted with `UNIQUE(idempotency_key)` and `status = 'pending'` **before** any TMS POST call.
   - Prevents conflicting double-bookings (e.g., two `reattempt` writes for the same `ndr_id`).
3. **Lost-Response Reconciliation**:
   - On `5xx`, `429`, timeout, or socket reset, retries with exponential backoff + jitter using the **identical `Idempotency-Key`**.
   - If retries exhaust after an ambiguous failure, queries `GET /v1/shipments/{awb}` and inspects its timeline to verify whether the TMS committed the write before dropping the response.
4. **D1-Coordinated Rate Limiting (`rate_limit_state`)**:
   - Tracks per-key sliding 60s window capped at **28 req/min** (safety buffer under TMS's 30 req/min).
   - Stores `retry_after_until` timestamps from `429 Retry-After` headers so concurrent Worker isolates back off together.
5. **Paginated Polling + Deduped Webhooks**:
   - `GET /v1/ndr?status=open&page=N&per_page=50` loops until `next_page === null`, deduping by `ndr_id`.
   - Webhook handler (`POST /api/webhooks/tms`) ignores duplicate `ndr.created` deliveries safely.

---

## 5. Safety & Privacy Boundaries

| Control | Implementation | Where Enforced |
|---|---|---|
| **PII Masking (LLM)** | Stored `customer_phone` and original `address_line1` are **never** placed in LLM prompts. Inbound text is scrubbed for Indian phone numbers, emails, and OTPs (`redactForLlm`). `assertNoPiiLeak` verifies cleanliness. | `src/worker/safety/pii.ts`, `orchestrator.ts` |
| **PII Masking (Logs & Timeline)** | `createLogger` recursively passes every log entry through `redactObject` (`phone`, `address_line1`, `tms_api_key`, `apiKey`, `authorization` → masked/redacted). | `src/worker/safety/logger.ts`, `repository.ts` |
| **No-Promise Guard** | Blocks discount, refund, coupon, cashback, waiver, and free-delivery promises across EN, Hinglish, Hindi (`छूट`/`रिफंड`), and Tamil (`தள்ளுபடி`/`பணம் திரும்ப`), allowing explicit refusals. | `src/worker/safety/policy.ts` |
| **Opt-Out (`STOP`)** | Deterministic pre-LLM check (carefully excluding address phrases like `"near bus stop"`). Calls TMS `/opt-out` immediately, sends **1** confirmation, suppresses all future turns, reminders, and voice calls. | `policy.ts`, `orchestrator.ts`, `reminder.ts` |
| **Abuse Handling** | Polite close sharing `brandConfig.opsContact`, zero argument, zero TMS write-back. | `policy.ts`, `orchestrator.ts` |
| **IST Date & Slot Rules** | `Asia/Kolkata` offset math validates `today..+3 days`, strictly rejects Sundays (e.g., `2026-12-27` → `2026-12-28`), and parses clock times (`7pm` → `evening`, `2:30 pm` → `afternoon`, `10am` → `morning`) before LLM fallback. | `src/worker/agent/dates.ts` |
| **Pincode Check** | 6-digit regex + live `GET /v1/pincodes/{pin}` cached in D1 `pincode_cache` **before** confirmation or address write-back. | `client.ts`, `orchestrator.ts` |

---

## 6. Groq Hybrid Orchestration & Unit Economics

- **Hybrid Strategy:** Deterministic handlers execute instantly for clear intents (`STOP`, abuse, discount demands, confirmations, structured slot/date/pincode extraction). Ambiguous/freeform messages invoke **Groq `openai/gpt-oss-120b`** (`structured_outputs`, `reasoning_effort: "low"`), falling back automatically to **`openai/gpt-oss-20b`** on `429`/transient errors.
- **Cost Model (₹ per rescued shipment):**
  - `openai/gpt-oss-120b`: `$0.33 / 1M` input, `$0.71 / 1M` output (`$0.17` cached) at `₹85/USD`.
  - `openai/gpt-oss-20b`: `$0.17 / 1M` input, `$0.36 / 1M` output.
  - Estimated WhatsApp utility session charge: `₹0.12 / conversation`.
  - Total stays **dramatically below Ritu's ₹10/rescued-shipment ceiling**. Verified live on `openai/gpt-oss-120b`: `651` in / `177` out tokens ≈ `₹0.03` LLM + `₹0.12` WhatsApp = **`₹0.15`/conversation**.

---

## 7. Failure Modes & Recovery Table

| Failure Mode | System Behavior | Ops Visibility |
|---|---|---|
| TMS returns random `5xx` | Exponential backoff + jitter retry (same `Idempotency-Key`). | Timeline event + structured log |
| TMS returns `429` | Updates D1 `retry_after_until`, sleeps per `Retry-After`. | Structured warning log |
| TMS drops write response after commit | Retries with same key → if exhausted, reconciles via `GET /v1/shipments/{awb}`. | Timeline shows `(reconciled)` |
| TMS webhook drops `ndr.created` | Paginated poller (`POST /api/ndr/sync`) catches missed NDRs. | Ops sync toast + timeline |
| Groq `429` / timeout | Falls back to `openai/gpt-oss-20b`, then deterministic parser. | Structured warning log |
| Customer gives invalid/5-digit pincode | Rejected before confirmation; draft `line1`/`landmark` preserved. | `pincode_checked` timeline event |
| Customer ignores outreach | Cron sends **1** reminder, then transitions to `handed_off` (optional Voice Call). | Queue status + `reminder_sent` event |

---

## 8. Key Trade-Offs

1. **Hybrid deterministic + LLM vs. pure LLM:** Slightly more code in `dates.ts`/`policy.ts`, in exchange for 100% reliable `STOP` opt-out, zero Sunday/pincode bugs, near-zero token cost, and predictable performance under Groq rate limits.
2. **D1-backed rate limiter vs. Durable Objects:** Simpler setup with zero extra Cloudflare billing/classes; trades exact strong consistency under high bursts for a conservative 28 req/min buffer under TMS's 30 req/min cap.
3. **Simulated WhatsApp web chat vs. Meta BSP:** Ships cleanly in 5 days without Meta template approval delays while keeping a clean message-handler boundary ready for Twilio/Gupshup WhatsApp BSP in Week 2.


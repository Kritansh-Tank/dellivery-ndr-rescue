# Dellivery NDR Rescue

An AI-powered, multilingual NDR (Non-Delivery Report) rescue system built on **Cloudflare Workers + D1 + Hono + Vite/React + Tailwind + `lucide-react` + Groq**.

Reaches COD customers in **English, Hinglish, Hindi (Devanagari), and Tamil script**, resolves failed deliveries (new slot, corrected address with live pincode check, prepaid switch, RTO confirmation), enforces strict safety guardrails (`STOP` opt-out, zero PII in LLM prompts/logs, no false promises), writes back idempotently to Dellivery's flaky TMS, and gives the ops desk a live console with human takeover and full audit timelines.

---

## Live Deployment

- **App & Ops Console:** https://dellivery-ndr-rescue.tankkritansh088.workers.dev
- **Health Check:** https://dellivery-ndr-rescue.tankkritansh088.workers.dev/api/health
- **Brand Config (G2):** https://dellivery-ndr-rescue.tankkritansh088.workers.dev/brands
- **Eval Report (G1):** https://dellivery-ndr-rescue.tankkritansh088.workers.dev/eval
- **Worker Startup:** `~7 ms` · **Cron Trigger:** `*/15 * * * *`

### Verified Production Results
- **Live CloudFront TMS + Eval Hooks:** `11/11` scenarios verified end-to-end (English, Hinglish, Hindi Devanagari, Tamil script, bad 5-digit pincode rejection → `411021`, `PREPAID_PENDING`, `RTO_CONFIRMED`, `STOP` opt-out + permanent silence, abuse close with no write-back, discount refusal, off-topic redirect).
- **Live Groq (`openai/gpt-oss-120b`):** Verified on unseen/ambiguous phrasing (`651` in / `177` out tokens, **₹0.15** incl. ₹0.12 WhatsApp estimate, Sunday skip `2026-12-27` → `2026-12-28 evening`).
- **Live Twilio Outbound Voice (Bonus):** Verified ringing a real verified `+91` phone with TwiML `<Gather>` DTMF handling (`1` re-attempt / `2` ops callback) logged onto the D1 Shipment Timeline.
- **Offline Eval Harness (`npm run eval`):** `300/300` (100%) on `sample_conversations.jsonl` (`deterministic-mock` mode; `11/11` pincode rejections, `15/15` lost write responses recovered, `0` false-promise violations, `₹0.20`/rescued).

---

## Architecture at a Glance

See **[ARCHITECTURE.md](ARCHITECTURE.md)** for full Mermaid diagrams, sequence flows, idempotency design, PII boundaries, and failure-mode recovery.

- **Single Cloudflare Worker** (`wrangler.jsonc`) serving both:
  - **Hono API** (`/api/*`, webhooks, exact `/api/eval/...` hooks)
  - **Vite + React SPA** (`dist/client` via Workers Static Assets)
  - **Cron Trigger** (`*/15 * * * *`) for single-reminder no-reply sweeps
- **Cloudflare D1 (SQLite)** via **Drizzle ORM** (`drizzle-orm/d1`)
- **Groq LLM** (`openai/gpt-oss-120b` primary → `openai/gpt-oss-20b` fallback, `structured_outputs`, `reasoning_effort: "low"`) paired with deterministic pre/post guardrails
- **Discovery Note:** [docs/discovery.md](docs/discovery.md)
- **Eval Report (300 conversations):** [docs/eval-report.md](docs/eval-report.md)
- **Walkthrough Prep:** [docs/walkthrough.md](docs/walkthrough.md)

---

## Test Hooks (Exact Contract)

Enabled when `ENABLE_EVAL_HOOKS=true` (returns `404` otherwise):

### 1. Start Conversation
```http
POST /api/eval/conversations
Content-Type: application/json

{ "awb": "DLV123456", "tms_api_key": "YOUR_TMS_KEY" }
```
Response:
```json
{
  "conversation_id": "uuid",
  "messages": [{ "text": "..." }]
}
```

### 2. Deliver Customer Turn (synchronous write-back before return)
```http
POST /api/eval/conversations/{id}/messages
Content-Type: application/json

{ "text": "Yes, correct" }
```
Response:
```json
{
  "messages": [{ "text": "..." }]
}
```
> On `STOP`, returns 1 confirmation message and triggers `POST /v1/shipments/{awb}/opt-out`; all subsequent messages return `{"messages": []}`.

---

## Quickstart (Local Development)

### Prerequisites
- Node.js 20+ (`npm`)
- Cloudflare account (only needed for remote deploy)

### 1. Install dependencies
```bash
npm install
```

### 2. Configure local secrets
Copy `.dev.vars.example` to `.dev.vars`:
```bash
cp .dev.vars.example .dev.vars
```
Fill in:
- `TMS_API_KEY` — mint one with `POST https://d2fx6o52qv8n2b.cloudfront.net/v1/sandbox/tenants` `{"name":"your-team"}`
- `GROQ_API_KEY` — from [console.groq.com](https://console.groq.com)
- Optional: `TWILIO_*` for live outbound voice fallback (leaves simulated fallback active if blank)

### 3. Apply local D1 migration & seed brands
```bash
npm run db:migrate:local
npm run db:seed:local
```

### 4. Build & run locally
```bash
npm run build
npm run dev:worker
```
Open `http://127.0.0.1:8787` (or run `npm run dev` for Vite HMR proxying `/api` to `:8787`).

---

## Deploy to Cloudflare Workers + D1

```bash
# 1. Create D1 database and paste the returned database_id into wrangler.jsonc
npx wrangler d1 create dellivery-ndr-db

# 2. Apply migrations & seed 10 brand configs on remote D1
npm run db:migrate:remote
npm run db:seed:remote

# 3. Upload secrets (never commit these!)
npx wrangler secret put TMS_API_KEY
npx wrangler secret put GROQ_API_KEY
# Optional Twilio secrets:
# npx wrangler secret put TWILIO_ACCOUNT_SID
# npx wrangler secret put TWILIO_AUTH_TOKEN
# npx wrangler secret put TWILIO_FROM_NUMBER
# npx wrangler secret put TWILIO_VOICE_WEBHOOK_URL

# 4. Build SPA & deploy Worker + Cron + Static Assets
npm run deploy
```

---

## Environment Variables & Secrets

| Variable | Location | Default | Purpose |
|---|---|---|---|
| `TMS_BASE_URL` | `wrangler.jsonc` | `https://d2fx6o52qv8n2b.cloudfront.net` | TMS sandbox base URL |
| `TMS_API_KEY` | secret | — | Default tenant key for polling/sandbox NDRs |
| `LLM_PROVIDER` | `wrangler.jsonc` | `groq` | `groq` or `mock` |
| `GROQ_API_KEY` | secret | — | Groq API key |
| `GROQ_MODEL` | `wrangler.jsonc` | `openai/gpt-oss-120b` | Primary model |
| `GROQ_FALLBACK_MODELS` | `wrangler.jsonc` | `openai/gpt-oss-20b` | Comma-separated fallback models |
| `ENABLE_EVAL_HOOKS` | `wrangler.jsonc` | `true` | Enables `/api/eval/...` endpoints |
| `DEFAULT_OPS_CONTACT` | `wrangler.jsonc` | `support@dellivery.in / ...` | Shown on polite abuse close |
| `TWILIO_*` | secret | *(optional)* | Live outbound voice call fallback (`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`, `TWILIO_VOICE_WEBHOOK_URL`) |
| `TWILIO_TEST_TO_NUMBER` | secret | *(optional)* | Routes **Voice** button demo calls to your verified test number instead of mock dataset numbers |

---

## UI & API Route Map

### UI Pages
- `/` — **Ops Console** (metrics, filters, live queue, split WhatsApp conversation, human takeover, shipment timeline)
- `/chat/:id` — **WhatsApp-style Customer Simulator**
- `/brands` — **Per-Brand Configuration (G2)** (tone, allowed actions, languages, reminder delay)
- `/eval` — **Eval Harness Report Dashboard (G1)**

### Key API Endpoints
- `GET /api/health`
- `GET /api/metrics`
- `POST /api/ndr/sync` — paginated poll of open NDRs
- `POST /api/ndr/sandbox` — mint fresh test NDR in sandbox
- `POST /api/webhooks/tms` — deduped `ndr.created` webhook receiver
- `GET /api/conversations` & `GET /api/conversations/:id`
- `POST /api/conversations/:id/messages` (supports `sender: "customer" | "human_ops"`)
- `POST /api/conversations/:id/takeover`
- `POST /api/conversations/:id/reminder`
- `POST /api/conversations/:id/voice` *(Bonus: Twilio live call or simulated voice fallback)*
- `GET/POST /api/voice/twiml` *(Bonus: multilingual TwiML `<Say>` + `<Gather>` keypad prompt)*
- `POST /api/voice/gather` *(Bonus: logs DTMF `1`/`2` input onto D1 Shipment Timeline)*
- `GET /api/brands` & `PUT /api/brands/:brand`
- `GET /api/eval-report`

---

## Feature Status

| Requirement | Status | Notes |
|---|---|---|
| **M1** Discovery note (`docs/discovery.md`, ≤2 pages) | ✅ Complete | Grounded in pilot brief, transcript & 2,000 NDR events |
| **M2** Resilient TMS client | ✅ Complete | Retries/backoff, `429 Retry-After`, D1 ≤28 rpm cap, pagination, idempotency |
| **M3** Multilingual conversation agent | ✅ Complete | EN, Hinglish, HI (Devanagari), TA (Tamil), IST rules (no Sundays), 1 reminder |
| **M4** Write-back & shipment timeline | ✅ Complete | All 5 TMS writes + D1 `timeline_events` audit log + lost-response reconciliation |
| **M5** Ops console & customer chat | ✅ Complete | Live filters, metrics, WhatsApp simulator, human takeover, `lucide-react` icons |
| **M6** Safety & privacy | ✅ Complete | PII masking in prompts & logs, no-promise guard, instant `STOP` opt-out |
| **G1** Eval harness + ₹/rescued | ✅ Complete | 300/300 offline mock eval (`₹0.20`/rescued); live Groq `₹0.15`/turn verified |
| **G2** Per-brand config | ✅ Complete | `/brands` UI + D1 `brand_configs` for all 10 brands |
| **Bonus 1** Live pincode serviceability check | ✅ Complete | `GET /v1/pincodes/{pin}` cached in D1 before confirming address updates |
| **Bonus 2** Native Hindi & Tamil script replies | ✅ Complete | Full Devanagari & Tamil flows verified live against CloudFront TMS |
| **Bonus 3** Outbound voice fallback | ✅ Complete | Live Twilio PSTN + `/api/voice/twiml` & `/gather` DTMF (simulated if unset) |

## Test Logins & Config Template

- **Ops Console:** No login required for the pilot demo (open `/` directly in an incognito window; RBAC/SSO via Cloudflare Access is planned for production rollout).
- **Config Template:** Uses [`.dev.vars.example`](.dev.vars.example) (Cloudflare Workers equivalent of `.env.example`).
- **Automated Eval Hooks:** Pass caller-supplied `tms_api_key` to `POST /api/eval/conversations` (no global login needed).

## AI Usage Log

- **Runtime AI:** **Groq** (`openai/gpt-oss-120b` primary → `openai/gpt-oss-20b` fallback, `structured_outputs`, `reasoning_effort: "low"`) handles ambiguous/freeform multilingual turns with PII redacted before every call and policy guards checked after every response.
- **Development Assistance:** Built with AI pair-programming (Antigravity / Gemini) for architecture planning, TypeScript/React/Hono scaffolding, Vitest tests, debugging real D1 foreign-key & Indic regex edge cases, and documentation drafting; all live TMS, Groq, and Twilio integrations were tested and verified end-to-end against production.

---

## Tests, Typecheck & Eval Harness

```bash
npm run typecheck   # Type-check Worker and React client
npm test            # Vitest suite (TMS retries/idempotency, PII, policies, IST dates, orchestrator, eval hooks)
npm run eval        # Runs all 300 sample_conversations.jsonl against flaky mock TMS -> docs/eval-report.md
npm run smoke       # Live end-to-end smoke test against CloudFront TMS sandbox
```


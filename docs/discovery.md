# Dellivery NDR Rescue — Discovery Note

**Prepared by:** Forward Deployed Engineer (5-day pilot placement)  
**Sponsor:** Ritu Malhotra, Head of Last-Mile Operations  
**Stakeholders:** Fatima (NDR Desk Lead, 40-person Gurugram team), Karan (TMS Engineer), D2C Brand Partners, Legal/Compliance

---

## 1. The Problem & Business Impact

Across Dellivery's 2,000 D2C brands, **~18% of Cash-on-Delivery (COD) shipments fail on first attempt** (NDR). Every failure that converts into Return-to-Origin (RTO) costs the brand **₹150–₹200 in two-way freight**, driving churn.

From the **2,000-event pilot dataset** (10 brands, 10 cities, all COD, 985 attempt-1 and 1,015 attempt-2):
- `CUSTOMER_NOT_REACHABLE` — **37.9%** (757): phone switched off / no answer at door
- `ADDRESS_ISSUE` — **23.1%** (462): pincode mismatch (176), house no. missing (151), landmark needed (135)
- `FUTURE_DELIVERY_REQUESTED` — **13.5%** (270): customer asked to come later
- `CUSTOMER_REFUSED` — **13.3%** (266): refused at door (136), claims not ordered (130)
- `COD_NOT_READY` — **12.3%** (245): cash unavailable; candidate for prepaid switch

Customer language skew (`preferred_language` on NDRs): Hindi **33.8%** (675), unknown **30.7%** (613), English **22.6%** (452), Tamil **13.0%** (260). The 300 sample conversations confirm heavy **Hinglish (Roman script)** usage alongside Hindi (Devanagari), Tamil script, and English.

---

## 2. Users & Today's Process

| User | Today's Workflow & Pain Points | Pilot Need |
|---|---|---|
| **COD Customer** | Misses call from unknown courier number; wants evening/next-day slot, UPI link, or address fix in their language. | Frictionless WhatsApp chat in EN / Hinglish / HI / TA; no spam. |
| **NDR Desk (40 agents)** | Works off exported spreadsheets; reaches only **~35%** of NDRs, often *after* the courier marks RTO. Handles angry/abusive replies manually. | Unified queue, live conversation transcript, 1-click takeover, auto-handoff on no-reply. |
| **Operations Head (Ritu)** | No real-time visibility into rescue %, cost per saved shipment, or brand-level promise violations. | Live metrics dashboard + ₹ cost per rescued shipment (<₹10). |
| **TMS Engineer (Karan)** | Legacy feed drops webhooks, enforces **30 req/min/key**, throws random `500`s, and double-books runs if retries omit `Idempotency-Key`. | Resilient poller + rate-limited, idempotent write-backs. |
| **D2C Brands & Legal** | Penalised for rogue 10% discount offers, double-booked couriers, and unconsented messaging. | Zero PII in LLM prompts/logs; zero false promises; instant `STOP` opt-out. |

---

## 3. Pilot Success Metrics (4-Week Targets)

| Metric | Baseline | 4-Week Target | Measurement Method |
|---|---|---|---|
| **RTO rate (pilot brands)** | 31% | **< 24%** | Closed NDRs ending in `rto` / total NDRs |
| **Re-attempt success rate** | ~35% reach | **> 70%** | Rescheduled/updated shipments delivered on next run |
| **Median time to resolve** | > 12 hrs | **< 2 hours** | `resolved_at - ndr_attempted_at` (first touch < 30 min) |
| **Cost per rescued shipment** | Manual calling | **< ₹10** | LLM tokens + channel cost ÷ rescued shipments |
| **Safety compliance** | Manual QA | **100%** | 0 PII leaks, 0 discount/refund promises, 100% `STOP` opt-outs |
| **Double-booking rate** | Vendor incidents | **0%** | Unique `Idempotency-Key` outbox enforcement |

---

## 4. Scope vs. Non-Scope (5-Day Pilot)

**In Scope (MVP)**
1. Resilient TMS client: paginated polling (`50/page`), webhook ingestion (`ndr.created`), per-key rate limiting (≤28 req/min), retry/backoff on `429`/`5xx`, deterministic `Idempotency-Key` outbox.
2. Multilingual chat agent (EN, Hinglish, Hindi Devanagari, Tamil script) with WhatsApp-style web simulator: reason-specific openers, IST date/slot validation (today..+3d, **no Sundays**), live pincode serviceability check, summarize-and-confirm before write-back, single reminder then ops handoff.
3. Safety layer: PII masking in LLM prompts & logs, deterministic `STOP` opt-out (immediate TMS write-back + permanent silence), abuse polite-close (no write-back), no-promise guard (EN/Hinglish/HI/TA).
4. Ops Console: live queue with filters, metrics bar, full per-shipment timeline, human takeover + manual reply/TMS override.
5. Good-to-haves & Bonus: 300-conversation eval harness with ₹ cost tracking, per-brand config (tone, allowed actions, languages), simulated/Twilio outbound voice fallback for non-repliers, native Hindi & Tamil script replies.

**Explicitly Out of Scope**
- Live WhatsApp Business API (BSP/Meta template approval) — simulated via web chat; clean channel adapter seam left for Week 2.
- Payment gateway checkout hosting — TMS generates and sends the prepaid link.
- Automated courier route re-sequencing or hub-level SLA disputes.
- Autonomous refund/discount issuance or address override for unserviceable pincodes.
- Multi-tenant RBAC/SSO for the 40-person desk (planned for post-pilot rollout).

---

## 5. Key Risks & Mitigations

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| **Lost write response causes double reschedule** | High | High | Persist deterministic `Idempotency-Key` in `tms_outbox` before calling TMS; retry with identical key; reconcile via `GET /v1/shipments/{awb}`. |
| **TMS `429` / `5xx` during NDR spikes** | High | Med | D1-coordinated per-key sliding window (≤28 req/min), `Retry-After` respect, exponential backoff with jitter. |
| **PII leakage into third-party LLM logs** | Med | Critical | Never include stored phone/original address in LLM prompts or logs; regex scrub inbound text; unit-test assertions on outbound prompt payloads. |
| **Hallucinated refund / discount promise** | Med | High | Hard multilingual post-LLM policy guard blocking promise patterns across EN/Hinglish/HI/TA with safe rewrite. |
| **Invalid date (Sunday / >+3d) or bad pincode** | High | Med | Deterministic IST (`Asia/Kolkata`) date validator rejecting Sundays; mandatory `GET /v1/pincodes/{pincode}` before confirming address updates. |
| **Spamming customers / ignoring `STOP`** | Med | Critical | Pre-LLM deterministic `STOP` gate executes immediate TMS opt-out and blocks all future messages/reminders/voice calls; max 1 reminder enforced. |
| **Small-model JSON / Tamil drift** | Med | Med | Hybrid deterministic parsing + Groq `openai/gpt-oss-120b` (`structured_outputs`, `low` reasoning) with `openai/gpt-oss-20b` fallback, validated against 300-conv eval. |


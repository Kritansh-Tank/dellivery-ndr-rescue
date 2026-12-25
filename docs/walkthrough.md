# Walkthrough Prep — Dellivery NDR Rescue

Notes for the FDE review walkthrough: role-play response, scoping trade-offs, and Week-1 production metrics.

---

## 1. Role-Play: Explaining a Wrong Reschedule to Ritu (Ops Head)

**Scenario:** A customer complains the courier arrived on the wrong slot / wrong day, or a shipment was scheduled twice.

**Structure of the response (own it → root cause → blast radius → fix → prevention):**
1. **Immediate ownership & customer fix:** "First, I've paused automated messages on that AWB, contacted the customer to confirm their preferred slot, and corrected the TMS entry so the courier doesn't make another wasted trip."
2. **Pull the exact shipment timeline:** Show the single audit view (`/api/conversations/:id`) — original courier remark, customer's verbatim message, parsed IST date/slot, confirmation turn (`Yes, correct`), exact `Idempotency-Key`, and TMS HTTP response/reconciliation status.
3. **Identify the exact failure bucket:**
   - *Case A — Customer phrase ambiguity (e.g., "kal" sent at 11:45 PM IST):* Fix date anchor to explicit calendar date (`Thu, 24 Dec`) in the confirmation message so there is zero midnight ambiguity.
   - *Case B — Duplicate retry / lost response:* Confirm via `tms_outbox` whether both calls shared the same `Idempotency-Key`. If a bug allowed a differing payload, tighten the DB uniqueness constraint on `(ndr_id, action)` and block concurrent writes.
   - *Case C — Courier app didn't refresh:* Reconcile local timeline vs. `GET /v1/shipments/{awb}` and escalate webhook lag to Karan.
4. **Prevent recurrence:** Add the exact conversation as a regression test in `sample_conversations` + Vitest so it never ships again.

---

## 2. Scoping Trade-Offs (5-Day Pilot)

- **Built deep:** Reliability (idempotent outbox + lost-response reconciliation + rate limiter), Safety (PII masking, `STOP` hard gate, multilingual no-promise guard), Multilingual accuracy (EN, Hinglish, Hindi Devanagari, Tamil script), Ops Console with human takeover, 300-conversation eval harness, per-brand config, and voice fallback seam.
- **Deferred intentionally:**
  - Live WhatsApp Business API (BSP template review takes days — built a clean channel seam + realistic web chat simulator).
  - SSO/RBAC for the 40-person Gurugram desk (add Cloudflare Access / Auth in Week 2).
  - Autonomous payment collection (TMS already sends the prepaid link).
  - Live multi-turn voice AI (provided Twilio REST hook + simulated transcript for non-repliers).

---

## 3. What to Measure in Week 1 of a Real Rollout

Start with a **shadow/canary rollout** (2 pilot brands, 10–20% of NDR traffic, attempt-1 only first):

1. **Delivery & Business KPIs:** First-touch latency (<30 min from NDR creation), reply rate by language & failure reason, re-attempt success rate (target >70%), RTO conversion vs. holdout control group (target 31% → <24%), median time to resolve (<2 hrs).
2. **Safety & Quality (daily audit):** `STOP` opt-out compliance (must be 100%), zero PII in Groq/LLM request logs, zero discount/refund promise incidents (sample 50 random chats/day in Hindi & Tamil), abuse escalation accuracy.
3. **Reliability & Ops Friction:** TMS `429`/`5xx` retry rate, lost-response reconciliation count, double-booking incidents (**must be 0**), human takeover rate (high takeover on a specific brand/reason highlights a prompt gap).
4. **Unit Economics:** Actual ₹/rescued shipment (Groq tokens + Meta WhatsApp utility session charge + voice fallback %) vs. Ritu's **₹10 ceiling** and **₹150–₹200 saved RTO freight**.


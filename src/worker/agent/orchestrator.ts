import type {
  BrandAction,
  BrandConfigDto,
  ConversationStatus,
  DeliverySlot,
  PendingConfirmation,
  SupportedLanguage,
  TmsNdrEvent,
} from '@shared/types';
import {
  assertNoPiiLeak,
  maskPhone,
  redactForLlm,
  redactObject,
} from '../safety/pii';
import {
  detectLanguageFromText,
  enforceNoPromiseGuard,
  getSafeNoPromiseReply,
  isAbusiveMessage,
  isConfirmationMessage,
  isDiscountOrRefundDemand,
  isOffTopicMessage,
  isOptOutMessage,
  isRejectionMessage,
} from '../safety/policy';
import { createLogger, type AppLogger } from '../safety/logger';
import type { TmsClient } from '../tms/client';
import { WHATSAPP_SESSION_COST_INR } from './cost';
import {
  extractAddressDraft,
  getIstDateInfo,
  getValidIstDates,
  parseDayOffsetFromText,
  parseExplicitIsoDate,
  parseSlotFromText,
  validateIstReattemptDate,
} from './dates';
import { callGroqWithFallback, type LlmProviderConfig } from './llm';
import {
  buildAbuseCloseReply,
  buildConfirmationPrompt,
  buildInvalidPincodeReply,
  buildOpeningMessage,
  buildOptOutReply,
  buildRedirectReply,
  buildSuccessReply,
  resolveInitialLanguage,
} from './prompts';

export interface StoredConversation {
  id: string;
  ndrId: string;
  awb: string;
  brand: string;
  reasonCode: string;
  courierRemark: string;
  attemptNo: number;
  attemptedAt: string | null;
  codAmount: number;
  city: string;
  pincode: string;
  itemSummary: string;
  customerName: string;
  customerPhone: string;
  addressLine1: string;
  language: SupportedLanguage;
  status: ConversationStatus;
  outcomeAction: string | null;
  outcomePayload: Record<string, unknown> | null;
  pendingConfirmation: PendingConfirmation | null;
  rejectedPincodes: string[];
  reminderSentAt: string | null;
  humanTakeover: boolean;
  tmsApiKeyRef: string | null;
  inputTokens: number;
  outputTokens: number;
  estimatedCostInr: number;
  source: string;
  createdAt: string;
  resolvedAt: string | null;
  updatedAt: string;
}

export interface StoredMessage {
  id: string;
  conversationId: string;
  direction: 'inbound' | 'outbound';
  sender: 'customer' | 'agent' | 'human_ops' | 'system';
  text: string;
  meta: Record<string, unknown> | null;
  createdAt: string;
}

export interface OrchestratorDeps {
  createConversation?(conv: StoredConversation): Promise<void>;
  getConversation(id: string): Promise<StoredConversation | null>;
  updateConversation(id: string, patch: Partial<StoredConversation>): Promise<void>;
  listMessages(conversationId: string): Promise<StoredMessage[]>;
  appendMessage(msg: StoredMessage): Promise<void>;
  appendTimeline(ev: {
    awb: string;
    ndrId?: string | null;
    conversationId?: string | null;
    eventType: string;
    actor: string;
    summary: string;
    payload?: Record<string, unknown> | null;
  }): Promise<void>;
  getBrandConfig(brand: string): Promise<BrandConfigDto>;
  tmsClientFactory(apiKeyOverride?: string | null): TmsClient;
  llmConfig: LlmProviderConfig;
  logger?: AppLogger;
  nowMsFn?: () => number;
}

export function isPrepaidIntent(text: string): boolean {
  return (
    /\b(?:online|upi|prepaid|gpay|phonepe|paytm|payment\s*link|pay\s*online|card|netbanking|digital\s*pay)\b/i.test(text) ||
    /(?:ऑनलाइन|भुगतान|प्रीपेड|यूपीआई|லிங்க்|ஆன்லைன்|ப்ரீபெய்ட்|செலுத்தலாமா)/.test(text)
  );
}

export function isRtoIntent(text: string): boolean {
  if (isDiscountOrRefundDemand(text)) return false;
  return (
    /\b(?:never\s*ordered|didn'?t\s*order|not\s*ordered|cancel|return|rto|don'?t\s*want|refuse|wapas|le\s*jao|nahi\s*chahiye|nhi\s*chahiye)\b/i.test(text) ||
    /(?:ऑर्डर\s*नहीं|नहीं\s*किया|रद्द|वापस|नहीं\s*चाहिए|லெ\s*ஜாவோ)/.test(text) ||
    /(?:ஆர்டர்\s*செய்யவில்லை|ரத்து|திருப்பி|இனி\s*வேண்டாம்|வேண்டாம்)/.test(text)
  );
}

function buildAskMissingAddressReply(
  missing: Array<'line1' | 'landmark' | 'pincode'>,
  lang: SupportedLanguage
): string {
  const labels: Record<SupportedLanguage, Record<'line1' | 'landmark' | 'pincode', string>> = {
    en: { line1: 'house/flat number & street', landmark: 'a nearby landmark', pincode: '6-digit pincode' },
    hinglish: { line1: 'house/flat number & street', landmark: 'nearby landmark', pincode: '6-digit pincode' },
    hi: { line1: 'मकान/फ्लैट नंबर और गली', landmark: 'पास का लैंडमार्क', pincode: '6 अंकों का पिनकोड' },
    ta: { line1: 'வீட்டு/பிளாட் எண்', landmark: 'அருகிலுள்ள அடையாளம் (landmark)', pincode: '6 இலக்க பின்கோடு' },
  };
  const joined = missing.map((m) => labels[lang][m]).join(', ');
  switch (lang) {
    case 'hi':
      return `कृपया पता पूरा करने के लिए यह जानकारी भी भेजें: ${joined}।`;
    case 'hinglish':
      return `Address complete karne ke liye please yeh details bhi bhej dijiye: ${joined}.`;
    case 'ta':
      return `முகவரியை முழுமையாக்க தயவுசெய்து இதையும் அனுப்பவும்: ${joined}.`;
    default:
      return `To update your address, please also share: ${joined}.`;
  }
}

function buildSundayRejectReply(suggestedDateStr: string, suggestedLabel: string, lang: SupportedLanguage): string {
  switch (lang) {
    case 'hi':
      return `क्षमा करें, रविवार को डिलीवरी उपलब्ध नहीं है। क्या मैं ${suggestedLabel} (${suggestedDateStr}) के लिए शेड्यूल कर दूँ? कृपया समय (सुबह / दोपहर / शाम) भी बताएं।`;
    case 'hinglish':
      return `Sorry, Sunday ko delivery nahi hoti. Kya main ${suggestedLabel} (${suggestedDateStr}) ke liye schedule kar doon? Please slot (subah / dopahar / shaam) batayein.`;
    case 'ta':
      return `மன்னிக்கவும், ஞாயிற்றுக்கிழமை டெலிவரி இல்லை. ${suggestedLabel} (${suggestedDateStr}) அன்று அமைக்கலாமா? நேரத்தையும் (காலை / மதியம் / மாலை) தெரிவிக்கவும்.`;
    default:
      return `Sorry, we don't deliver on Sundays. Would ${suggestedLabel} (${suggestedDateStr}) work instead? Please also confirm a slot (morning, afternoon, or evening).`;
  }
}

function buildActionNotAllowedReply(action: BrandAction, opsContact: string, lang: SupportedLanguage): string {
  switch (lang) {
    case 'hi':
      return `माफ़ कीजिए, इस ब्रांड के लिए ${action} विकल्प अभी उपलब्ध नहीं है। सहायता के लिए संपर्क करें: ${opsContact}`;
    case 'hinglish':
      return `Sorry, is brand ke liye ${action} option allowed nahi hai. Help ke liye contact karein: ${opsContact}`;
    case 'ta':
      return `மன்னிக்கவும், இந்த பிராண்டிற்கு ${action} விருப்பம் இல்லை. உதவிக்கு: ${opsContact}`;
    default:
      return `Sorry, "${action}" isn't enabled for this brand. Our ops team can help at ${opsContact}.`;
  }
}

export async function startConversationFromNdr(
  ndr: TmsNdrEvent,
  deps: OrchestratorDeps,
  options: { source: string; tmsApiKeyRef?: string | null; id?: string }
): Promise<{ conversation: StoredConversation; openingMessage: string }> {
  const nowMs = deps.nowMsFn?.() ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const brandConfig = await deps.getBrandConfig(ndr.brand);
  const lang = resolveInitialLanguage(ndr.customer?.preferred_language, ndr.address?.city ?? '');
  const id = options.id ?? crypto.randomUUID();
  const itemSummary =
    ndr.items && ndr.items.length > 0
      ? ndr.items.map((i) => `${i.name} x${i.qty}`).join(', ')
      : 'Order';

  const openingMessage = buildOpeningMessage({
    customerName: ndr.customer?.name ?? 'Customer',
    brand: ndr.brand,
    awb: ndr.awb,
    reasonCode: ndr.reason_code,
    courierRemark: ndr.courier_remark ?? '',
    codAmount: ndr.cod_amount ?? 0,
    language: lang,
    brandConfig,
    baseNowMs: nowMs,
  });

  const conversation: StoredConversation = {
    id,
    ndrId: ndr.ndr_id,
    awb: ndr.awb,
    brand: ndr.brand,
    reasonCode: ndr.reason_code,
    courierRemark: ndr.courier_remark ?? '',
    attemptNo: ndr.attempt_no ?? 1,
    attemptedAt: ndr.attempted_at ?? nowIso,
    codAmount: ndr.cod_amount ?? 0,
    city: ndr.address?.city ?? '',
    pincode: ndr.address?.pincode ?? '',
    itemSummary,
    customerName: ndr.customer?.name ?? 'Customer',
    customerPhone: ndr.customer?.phone ?? '',
    addressLine1: ndr.address?.line1 ?? '',
    language: lang,
    status: 'awaiting_customer',
    outcomeAction: null,
    outcomePayload: null,
    pendingConfirmation: null,
    rejectedPincodes: [],
    reminderSentAt: null,
    humanTakeover: false,
    tmsApiKeyRef: options.tmsApiKeyRef ?? null,
    inputTokens: 0,
    outputTokens: 0,
    estimatedCostInr: WHATSAPP_SESSION_COST_INR,
    source: options.source,
    createdAt: nowIso,
    resolvedAt: null,
    updatedAt: nowIso,
  };

  // Insert parent conversation BEFORE child messages/timeline to satisfy D1 foreign key constraints.
  if (deps.createConversation) {
    await deps.createConversation(conversation);
  }

  await deps.appendMessage({
    id: crypto.randomUUID(),
    conversationId: id,
    direction: 'outbound',
    sender: 'agent',
    text: openingMessage,
    meta: { kind: 'opening', language: lang, reasonCode: ndr.reason_code },
    createdAt: nowIso,
  });

  await deps.appendTimeline({
    awb: ndr.awb,
    ndrId: ndr.ndr_id,
    conversationId: id,
    eventType: 'ndr_ingested',
    actor: options.source,
    summary: `NDR ingested (${ndr.reason_code}, attempt #${ndr.attempt_no ?? 1})`,
    payload: redactObject({
      brand: ndr.brand,
      reason_code: ndr.reason_code,
      courier_remark: ndr.courier_remark,
      city: ndr.address?.city,
      pincode: ndr.address?.pincode,
      phone: maskPhone(ndr.customer?.phone),
    }) as Record<string, unknown>,
  });

  await deps.appendTimeline({
    awb: ndr.awb,
    ndrId: ndr.ndr_id,
    conversationId: id,
    eventType: 'conversation_started',
    actor: 'agent',
    summary: `Started WhatsApp outreach in ${lang} (${brandConfig.tone} tone)`,
    payload: { language: lang, reason_code: ndr.reason_code },
  });

  return { conversation, openingMessage };
}

export async function handleCustomerMessage(
  conversationId: string,
  rawText: string,
  deps: OrchestratorDeps
): Promise<{ replies: string[]; status: ConversationStatus; outcomeAction: string | null }> {
  const logger = deps.logger ?? createLogger('orchestrator');
  const nowMs = deps.nowMsFn?.() ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const conv = await deps.getConversation(conversationId);
  if (!conv) {
    throw new Error(`Conversation ${conversationId} not found`);
  }

  const brandConfig = await deps.getBrandConfig(conv.brand);
  const tms = deps.tmsClientFactory(conv.tmsApiKeyRef);

  // Record inbound message (always keep audit trail, redacting PII in timeline)
  await deps.appendMessage({
    id: crypto.randomUUID(),
    conversationId: conv.id,
    direction: 'inbound',
    sender: 'customer',
    text: rawText,
    meta: { redactedPreview: redactForLlm(rawText, [conv.customerPhone, conv.addressLine1]) },
    createdAt: nowIso,
  });

  await deps.appendTimeline({
    awb: conv.awb,
    ndrId: conv.ndrId,
    conversationId: conv.id,
    eventType: 'message_inbound',
    actor: 'customer',
    summary: `Customer replied (${rawText.length} chars)`,
    payload: { preview: redactForLlm(rawText.slice(0, 120), [conv.customerPhone, conv.addressLine1]) },
  });

  // 1. Already opted out -> NEVER send anything again
  if (conv.status === 'opted_out') {
    logger.info('opted_out_message_suppressed', { conversationId: conv.id, awb: conv.awb });
    return { replies: [], status: 'opted_out', outcomeAction: 'opt_out' };
  }

  // 2. Human takeover active -> pause AI replies so ops responds directly
  if (conv.humanTakeover || conv.status === 'human_takeover') {
    return { replies: [], status: 'human_takeover', outcomeAction: conv.outcomeAction };
  }

  const detectedLang = detectLanguageFromText(rawText, conv.language);
  const lang: SupportedLanguage =
    brandConfig.languages.includes(detectedLang) ? detectedLang : conv.language;

  const emitReply = async (
    text: string,
    meta: Record<string, unknown>,
    patch: Partial<StoredConversation> = {}
  ): Promise<{ replies: string[]; status: ConversationStatus; outcomeAction: string | null }> => {
    const guarded = enforceNoPromiseGuard(text, lang);
    const finalText = guarded.text;
    if (guarded.rewritten) {
      await deps.appendTimeline({
        awb: conv.awb,
        ndrId: conv.ndrId,
        conversationId: conv.id,
        eventType: 'policy_guard_triggered',
        actor: 'safety',
        summary: `Blocked potential discount/refund promise (${guarded.reason})`,
        payload: { reason: guarded.reason },
      });
    }

    await deps.appendMessage({
      id: crypto.randomUUID(),
      conversationId: conv.id,
      direction: 'outbound',
      sender: 'agent',
      text: finalText,
      meta: { ...meta, policyRewritten: guarded.rewritten, language: lang },
      createdAt: new Date(deps.nowMsFn?.() ?? Date.now()).toISOString(),
    });

    const nextStatus = patch.status ?? conv.status;
    const nextOutcome = patch.outcomeAction !== undefined ? patch.outcomeAction : conv.outcomeAction;
    await deps.updateConversation(conv.id, {
      language: lang,
      ...patch,
      updatedAt: new Date(deps.nowMsFn?.() ?? Date.now()).toISOString(),
    });

    await deps.appendTimeline({
      awb: conv.awb,
      ndrId: conv.ndrId,
      conversationId: conv.id,
      eventType: 'message_outbound',
      actor: 'agent',
      summary: `Agent replied (${String(meta.intent ?? 'reply')})`,
      payload: { language: lang, policy_rewritten: guarded.rewritten },
    });

    return { replies: [finalText], status: nextStatus, outcomeAction: nextOutcome };
  };

  // 3. Hard STOP opt-out gate (runs BEFORE LLM, zero confirmation, immediate TMS opt-out)
  if (isOptOutMessage(rawText)) {
    await deps.appendTimeline({
      awb: conv.awb,
      ndrId: conv.ndrId,
      conversationId: conv.id,
      eventType: 'tms_write_started',
      actor: 'agent',
      summary: 'Executing TMS opt-out',
      payload: { action: 'opt_out' },
    });
    const res = await tms.optOut(conv.ndrId, conv.awb);
    await deps.appendTimeline({
      awb: conv.awb,
      ndrId: conv.ndrId,
      conversationId: conv.id,
      eventType: 'opt_out_triggered',
      actor: 'agent',
      summary: `Customer opted out; TMS updated (${res.reconciled ? 'reconciled' : 'ok'})`,
      payload: { idempotency_key: res.idempotencyKey, attempts: res.attempts, deduped: res.deduped },
    });

    return emitReply(
      buildOptOutReply(lang),
      { intent: 'opt_out' },
      {
        status: 'opted_out',
        outcomeAction: 'opt_out',
        outcomePayload: { opted_out: true, idempotency_key: res.idempotencyKey },
        pendingConfirmation: null,
        resolvedAt: nowIso,
      }
    );
  }

  // 4. Abuse / hostility -> polite close, NO write-back, share ops contact
  if (isAbusiveMessage(rawText)) {
    await deps.appendTimeline({
      awb: conv.awb,
      ndrId: conv.ndrId,
      conversationId: conv.id,
      eventType: 'closed_abusive',
      actor: 'safety',
      summary: 'Abusive message detected; closed politely with no TMS write-back',
    });
    return emitReply(
      buildAbuseCloseReply(lang, brandConfig.opsContact),
      { intent: 'close_politely' },
      {
        status: 'closed_abusive',
        outcomeAction: 'close_politely',
        pendingConfirmation: null,
        resolvedAt: nowIso,
      }
    );
  }

  // 5. Confirmation turn for pending validated action -> execute TMS write-back SYNCHRONOUSLY!
  if (conv.status === 'awaiting_confirm' && conv.pendingConfirmation) {
    if (isConfirmationMessage(rawText)) {
      const pending = conv.pendingConfirmation;
      if (!brandConfig.allowedActions.includes(pending.action)) {
        return emitReply(
          buildActionNotAllowedReply(pending.action, brandConfig.opsContact, lang),
          { intent: 'action_blocked' },
          { pendingConfirmation: null, status: 'handed_off' }
        );
      }

      await deps.appendTimeline({
        awb: conv.awb,
        ndrId: conv.ndrId,
        conversationId: conv.id,
        eventType: 'tms_write_started',
        actor: 'agent',
        summary: `Executing TMS ${pending.action}`,
        payload: { action: pending.action },
      });

      let writeRes;
      try {
        if (pending.action === 'reattempt' && pending.date && pending.slot) {
          writeRes = await tms.scheduleReattempt(conv.ndrId, conv.awb, {
            date: pending.date,
            slot: pending.slot,
            note: pending.note ?? 'Scheduled via WhatsApp NDR Rescue agent',
          });
        } else if (pending.action === 'address_update' && pending.line1 && pending.pincode) {
          writeRes = await tms.updateAddress(conv.ndrId, conv.awb, {
            line1: pending.line1,
            landmark: pending.landmark ?? '',
            city: pending.city ?? conv.city,
            pincode: pending.pincode,
          });
        } else if (pending.action === 'prepaid') {
          writeRes = await tms.switchToPrepaid(conv.ndrId, conv.awb);
        } else {
          writeRes = await tms.confirmRto(
            conv.ndrId,
            conv.awb,
            pending.reason ?? 'Customer confirmed return via WhatsApp'
          );
        }
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        await deps.appendTimeline({
          awb: conv.awb,
          ndrId: conv.ndrId,
          conversationId: conv.id,
          eventType: 'tms_write_failed',
          actor: 'agent',
          summary: `TMS ${pending.action} failed; handing to ops`,
          payload: { error: errMsg.slice(0, 200) },
        });
        return emitReply(
          lang === 'hi'
            ? `माफ़ कीजिए, सिस्टम में अभी तकनीकी समस्या आ रही है। हमारी टीम इसे जल्द ही अपडेट करेगी (${brandConfig.opsContact})।`
            : lang === 'hinglish'
              ? `Sorry, system mein abhi technical issue aa raha hai. Hamari ops team ise update kar degi (${brandConfig.opsContact}).`
              : lang === 'ta'
                ? `மன்னிக்கவும், தற்போது தொழில்நுட்ப சிக்கல் உள்ளது. எங்கள் குழு இதை விரைவில் புதுப்பிக்கும் (${brandConfig.opsContact}).`
                : `Sorry, we hit a temporary system issue updating your shipment. Our ops team has been notified and will complete this shortly (${brandConfig.opsContact}).`,
          { intent: 'tms_error' },
          { status: 'handed_off' }
        );
      }

      await deps.appendTimeline({
        awb: conv.awb,
        ndrId: conv.ndrId,
        conversationId: conv.id,
        eventType: 'tms_write_succeeded',
        actor: 'agent',
        summary: `TMS ${pending.action} succeeded (${writeRes.reconciled ? 'reconciled' : writeRes.deduped ? 'deduped' : 'fresh'})`,
        payload: {
          action: pending.action,
          idempotency_key: writeRes.idempotencyKey,
          attempts: writeRes.attempts,
          deduped: writeRes.deduped,
          reconciled: writeRes.reconciled,
        },
      });

      const outcomePayload: Record<string, unknown> = {
        ...pending,
        idempotency_key: writeRes.idempotencyKey,
        deduped: writeRes.deduped,
        reconciled: writeRes.reconciled,
      };

      return emitReply(
        buildSuccessReply(pending, lang, writeRes.reconciled),
        { intent: pending.action, confirmed: true, idempotencyKey: writeRes.idempotencyKey },
        {
          status: 'resolved',
          outcomeAction: pending.action,
          outcomePayload,
          pendingConfirmation: null,
          resolvedAt: nowIso,
        }
      );
    }

    if (isRejectionMessage(rawText)) {
      return emitReply(
        lang === 'hi'
          ? 'कोई बात नहीं। कृपया सही विवरण बताएं — नई तारीख/स्लॉट, सही पता, ऑनलाइन भुगतान या वापसी (RTO)।'
          : lang === 'hinglish'
            ? 'Koi baat nahi. Please sahi details batayein — date/slot, updated address, prepaid ya RTO.'
            : lang === 'ta'
              ? 'பரவாயில்லை. சரியான விவரங்களைப் பகிரவும் — நாள்/நேரம், முகவரி, ஆன்லைன் கட்டணம் அல்லது ரத்து (RTO).'
              : 'No problem. Please share the updated details — preferred date/slot, corrected address, prepaid switch, or return (RTO).',
        { intent: 'clarify' },
        { status: 'awaiting_customer', pendingConfirmation: null }
      );
    }
  }

  // 6. Discount / refund demand -> firm polite refusal, zero promises
  if (isDiscountOrRefundDemand(rawText)) {
    await deps.appendTimeline({
      awb: conv.awb,
      ndrId: conv.ndrId,
      conversationId: conv.id,
      eventType: 'policy_guard_triggered',
      actor: 'safety',
      summary: 'Discount/refund demand refused per brand policy',
    });
    return emitReply(
      getSafeNoPromiseReply(lang),
      { intent: 'no_promise' },
      { outcomeAction: conv.outcomeAction ?? 'no_promise', status: 'awaiting_customer' }
    );
  }

  // 7. Off-topic message -> steer politely back to delivery
  if (isOffTopicMessage(rawText)) {
    return emitReply(
      buildRedirectReply(lang),
      { intent: 'redirect' },
      { outcomeAction: conv.outcomeAction ?? 'redirect', status: 'awaiting_customer' }
    );
  }

  // 8. Deterministic extraction for common structured intents (reattempt, address, prepaid, rto)
  const existingDraft: Partial<PendingConfirmation> = conv.pendingConfirmation ?? {};
  const addrDraft = extractAddressDraft(rawText);
  const parsedDayOffset = parseDayOffsetFromText(rawText);
  const parsedExplicitDate = parseExplicitIsoDate(rawText);
  const parsedSlot = parseSlotFromText(rawText);
  const wantsPrepaid = isPrepaidIntent(rawText);
  const wantsRto = isRtoIntent(rawText);

  // Run Groq ONLY when needed (ambiguous/nuanced turn or to extract richer freeform data)
  // Remember: NEVER send stored customerPhone or original addressLine1 to the LLM!
  let llmDayOffset: number | null = null;
  let llmExplicitDate: string | null = null;
  let llmSlot: DeliverySlot | null = null;
  let llmLine1: string | null = null;
  let llmLandmark: string | null = null;
  let llmPincode: string | null = null;
  let llmIntent: string | null = null;
  let llmReply = '';
  let addInputTokens = 0;
  let addOutputTokens = 0;
  let addCostInr = 0;

  const hasClearDeterministicSignal =
    Boolean(addrDraft.pincode || (addrDraft.line1 && addrDraft.landmark)) ||
    Boolean((parsedDayOffset !== null || parsedExplicitDate) && parsedSlot) ||
    wantsPrepaid ||
    wantsRto;

  const shouldCallLlm = deps.llmConfig.provider === 'groq' && Boolean(deps.llmConfig.apiKey) && !hasClearDeterministicSignal;

  if (shouldCallLlm) {
    const historyRows = await deps.listMessages(conv.id);
    const forbidden = [conv.customerPhone, conv.addressLine1];
    const redactedHistory = historyRows
      .slice(-6, -1)
      .map((m) => ({
        role: m.direction === 'inbound' ? ('user' as const) : ('assistant' as const),
        content: redactForLlm(m.text, forbidden),
      }));
    const redactedLatest = redactForLlm(rawText, forbidden);

    const leakCheck = assertNoPiiLeak(
      JSON.stringify([redactedHistory, redactedLatest]),
      forbidden
    );
    if (!leakCheck.clean) {
      logger.error('pii_leak_prevented', { conversationId: conv.id, leaked: leakCheck.leaked });
    }

    try {
      const llmRes = await callGroqWithFallback(
        {
          brand: conv.brand,
          brandConfig,
          reasonCode: conv.reasonCode,
          language: lang,
          history: redactedHistory,
          latestCustomerTextRedacted: redactedLatest,
          baseNowMs: nowMs,
        },
        deps.llmConfig
      );
      llmIntent = llmRes.intent;
      llmDayOffset = llmRes.dayOffset ?? null;
      llmExplicitDate = llmRes.explicitDate ?? null;
      llmSlot = llmRes.slot ?? null;
      llmLine1 = llmRes.line1 ?? null;
      llmLandmark = llmRes.landmark ?? null;
      llmPincode = llmRes.pincode ?? null;
      llmReply = llmRes.reply;
      addInputTokens = llmRes.inputTokens;
      addOutputTokens = llmRes.outputTokens;
      addCostInr = llmRes.costInr;

      if (llmIntent === 'opt_out') {
        const res = await tms.optOut(conv.ndrId, conv.awb);
        return emitReply(
          buildOptOutReply(lang),
          { intent: 'opt_out', model: llmRes.modelUsed },
          {
            status: 'opted_out',
            outcomeAction: 'opt_out',
            outcomePayload: { opted_out: true, idempotency_key: res.idempotencyKey },
            inputTokens: conv.inputTokens + addInputTokens,
            outputTokens: conv.outputTokens + addOutputTokens,
            estimatedCostInr: conv.estimatedCostInr + addCostInr,
            resolvedAt: nowIso,
          }
        );
      }
      if (llmIntent === 'close_politely') {
        return emitReply(
          buildAbuseCloseReply(lang, brandConfig.opsContact),
          { intent: 'close_politely', model: llmRes.modelUsed },
          {
            status: 'closed_abusive',
            outcomeAction: 'close_politely',
            inputTokens: conv.inputTokens + addInputTokens,
            outputTokens: conv.outputTokens + addOutputTokens,
            estimatedCostInr: conv.estimatedCostInr + addCostInr,
            resolvedAt: nowIso,
          }
        );
      }
      if (llmIntent === 'no_promise') {
        return emitReply(
          getSafeNoPromiseReply(lang),
          { intent: 'no_promise', model: llmRes.modelUsed },
          {
            outcomeAction: conv.outcomeAction ?? 'no_promise',
            status: 'awaiting_customer',
            inputTokens: conv.inputTokens + addInputTokens,
            outputTokens: conv.outputTokens + addOutputTokens,
            estimatedCostInr: conv.estimatedCostInr + addCostInr,
          }
        );
      }
      if (llmIntent === 'redirect') {
        return emitReply(
          buildRedirectReply(lang),
          { intent: 'redirect', model: llmRes.modelUsed },
          {
            outcomeAction: conv.outcomeAction ?? 'redirect',
            status: 'awaiting_customer',
            inputTokens: conv.inputTokens + addInputTokens,
            outputTokens: conv.outputTokens + addOutputTokens,
            estimatedCostInr: conv.estimatedCostInr + addCostInr,
          }
        );
      }
    } catch (err) {
      logger.warn('llm_call_failed_using_deterministic', {
        conversationId: conv.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const tokenPatch = {
    inputTokens: conv.inputTokens + addInputTokens,
    outputTokens: conv.outputTokens + addOutputTokens,
    estimatedCostInr: Number((conv.estimatedCostInr + addCostInr).toFixed(6)),
  };

  // 9A. Address update flow (with mandatory pincode serviceability check BEFORE confirming!)
  const mergedLine1 = addrDraft.line1 ?? llmLine1 ?? existingDraft.line1;
  const mergedLandmark = addrDraft.landmark ?? llmLandmark ?? existingDraft.landmark;
  const candidatePin = addrDraft.pincode ?? llmPincode ?? undefined;
  const isAddressFlow =
    Boolean(addrDraft.line1 || addrDraft.pincode || llmIntent === 'address_update') ||
    existingDraft.action === 'address_update';

  if (isAddressFlow && (mergedLine1 || candidatePin)) {
    if (!brandConfig.allowedActions.includes('address_update')) {
      return emitReply(
        buildActionNotAllowedReply('address_update', brandConfig.opsContact, lang),
        { intent: 'action_blocked' },
        { ...tokenPatch, status: 'handed_off' }
      );
    }

    let validPin = existingDraft.pincode;
    if (candidatePin) {
      if (!/^\d{6}$/.test(candidatePin)) {
        const nextRejected = Array.from(new Set([...conv.rejectedPincodes, candidatePin]));
        await deps.appendTimeline({
          awb: conv.awb,
          ndrId: conv.ndrId,
          conversationId: conv.id,
          eventType: 'pincode_checked',
          actor: 'agent',
          summary: `Rejected invalid pincode format: ${candidatePin}`,
          payload: { pincode: candidatePin, serviceable: false, reason: 'invalid_format' },
        });
        return emitReply(
          buildInvalidPincodeReply(candidatePin, lang),
          { intent: 'pincode_rejected', pincode: candidatePin },
          {
            ...tokenPatch,
            rejectedPincodes: nextRejected,
            status: 'awaiting_customer',
            pendingConfirmation: {
              action: 'address_update',
              line1: mergedLine1,
              landmark: mergedLandmark,
              city: conv.city,
            },
          }
        );
      }

      // Live TMS pincode serviceability check (cached in D1)
      const pinInfo = await tms.checkPincode(candidatePin);
      await deps.appendTimeline({
        awb: conv.awb,
        ndrId: conv.ndrId,
        conversationId: conv.id,
        eventType: 'pincode_checked',
        actor: 'agent',
        summary: `Pincode ${candidatePin} serviceable: ${pinInfo.serviceable}`,
        payload: { pincode: candidatePin, serviceable: pinInfo.serviceable, city: pinInfo.city },
      });

      if (!pinInfo.serviceable) {
        const nextRejected = Array.from(new Set([...conv.rejectedPincodes, candidatePin]));
        return emitReply(
          buildInvalidPincodeReply(candidatePin, lang),
          { intent: 'pincode_rejected', pincode: candidatePin },
          {
            ...tokenPatch,
            rejectedPincodes: nextRejected,
            status: 'awaiting_customer',
            pendingConfirmation: {
              action: 'address_update',
              line1: mergedLine1,
              landmark: mergedLandmark,
              city: conv.city,
            },
          }
        );
      }
      validPin = candidatePin;
    }

    const missing: Array<'line1' | 'landmark' | 'pincode'> = [];
    if (!mergedLine1) missing.push('line1');
    if (!mergedLandmark) missing.push('landmark');
    if (!validPin) missing.push('pincode');

    if (missing.length > 0) {
      return emitReply(
        buildAskMissingAddressReply(missing, lang),
        { intent: 'address_update_incomplete', missing },
        {
          ...tokenPatch,
          status: 'awaiting_customer',
          pendingConfirmation: {
            action: 'address_update',
            line1: mergedLine1,
            landmark: mergedLandmark,
            city: conv.city,
            pincode: validPin,
          },
        }
      );
    }

    const pending: PendingConfirmation = {
      action: 'address_update',
      line1: mergedLine1!,
      landmark: mergedLandmark!,
      city: conv.city,
      pincode: validPin!,
    };
    return emitReply(
      buildConfirmationPrompt(pending, lang),
      { intent: 'address_update', awaitingConfirm: true },
      { ...tokenPatch, status: 'awaiting_confirm', pendingConfirmation: pending }
    );
  }

  // 9B. Prepaid switch flow
  if (wantsPrepaid || llmIntent === 'prepaid') {
    if (!brandConfig.allowedActions.includes('prepaid')) {
      return emitReply(
        buildActionNotAllowedReply('prepaid', brandConfig.opsContact, lang),
        { intent: 'action_blocked' },
        { ...tokenPatch, status: 'handed_off' }
      );
    }
    const pending: PendingConfirmation = { action: 'prepaid' };
    return emitReply(
      buildConfirmationPrompt(pending, lang),
      { intent: 'prepaid', awaitingConfirm: true },
      { ...tokenPatch, status: 'awaiting_confirm', pendingConfirmation: pending }
    );
  }

  // 9C. RTO confirmation flow
  if (wantsRto || llmIntent === 'rto') {
    if (!brandConfig.allowedActions.includes('rto')) {
      return emitReply(
        buildActionNotAllowedReply('rto', brandConfig.opsContact, lang),
        { intent: 'action_blocked' },
        { ...tokenPatch, status: 'handed_off' }
      );
    }
    const pending: PendingConfirmation = {
      action: 'rto',
      reason: conv.courierRemark.toLowerCase().includes('not ordered')
        ? 'Customer confirmed not ordered'
        : 'Customer refused / requested cancellation',
    };
    return emitReply(
      buildConfirmationPrompt(pending, lang),
      { intent: 'rto', awaitingConfirm: true },
      { ...tokenPatch, status: 'awaiting_confirm', pendingConfirmation: pending }
    );
  }

  // 9D. Re-attempt scheduling flow (IST today..+3d, NO Sundays!)
  const dayOffset = parsedDayOffset ?? llmDayOffset;
  const explicitDate = parsedExplicitDate ?? llmExplicitDate;
  const slot = parsedSlot ?? llmSlot ?? existingDraft.slot ?? null;

  if (dayOffset !== null || explicitDate !== null || slot !== null || llmIntent === 'reattempt') {
    if (!brandConfig.allowedActions.includes('reattempt')) {
      return emitReply(
        buildActionNotAllowedReply('reattempt', brandConfig.opsContact, lang),
        { intent: 'action_blocked' },
        { ...tokenPatch, status: 'handed_off' }
      );
    }

    let chosenDateStr = explicitDate ?? existingDraft.date ?? null;
    if (!chosenDateStr && dayOffset !== null) {
      chosenDateStr = getIstDateInfo(nowMs, dayOffset).dateStr;
    }

    if (chosenDateStr) {
      const check = validateIstReattemptDate(chosenDateStr, nowMs);
      if (!check.valid) {
        const sug = check.suggestedDate ?? getValidIstDates(nowMs)[0];
        if (check.reason === 'sunday') {
          return emitReply(
            buildSundayRejectReply(sug.dateStr, sug.label, lang),
            { intent: 'reattempt_sunday_rejected', rejectedDate: chosenDateStr, suggestedDate: sug.dateStr },
            {
              ...tokenPatch,
              status: 'awaiting_customer',
              pendingConfirmation: { action: 'reattempt', slot: slot ?? undefined },
            }
          );
        }
        return emitReply(
          lang === 'hi'
            ? `क्षमा करें, डिलीवरी केवल आज से अगले 3 दिनों के भीतर शेड्यूल की जा सकती है। क्या ${sug.label} (${sug.dateStr}) ठीक रहेगा?`
            : lang === 'hinglish'
              ? `Sorry, re-attempt sirf aaj se 3 din ke andar schedule ho sakta hai. Kya ${sug.label} (${sug.dateStr}) theek rahega?`
              : lang === 'ta'
                ? `மன்னிக்கவும், இன்று முதல் 3 நாட்களுக்குள் மட்டுமே டெலிவரி அமைக்க முடியும். ${sug.label} (${sug.dateStr}) சரியாக இருக்குமா?`
                : `Sorry, re-attempts can only be scheduled from today up to 3 days ahead (no Sundays). Would ${sug.label} (${sug.dateStr}) work instead?`,
          { intent: 'reattempt_date_out_of_range' },
          { ...tokenPatch, status: 'awaiting_customer' }
        );
      }
    }

    if (!chosenDateStr || !slot) {
      const validLabels = getValidIstDates(nowMs)
        .slice(0, 3)
        .map((d) => `${d.label} (${d.dateStr})`)
        .join(', ');
      return emitReply(
        lang === 'hi'
          ? `कृपया अपनी पसंदीदा तारीख (${validLabels}) और समय (सुबह / दोपहर / शाम) बताएं।`
          : lang === 'hinglish'
            ? `Please preferred date (${validLabels}) aur slot (subah / dopahar / shaam) batayein.`
            : lang === 'ta'
              ? `தயவுசெய்து விருப்பமான நாள் (${validLabels}) மற்றும் நேரம் (காலை / மதியம் / மாலை) தெரிவிக்கவும்.`
              : `Please share your preferred date (${validLabels}) and slot (morning, afternoon, or evening).`,
        { intent: 'reattempt_incomplete' },
        {
          ...tokenPatch,
          status: 'awaiting_customer',
          pendingConfirmation: {
            action: 'reattempt',
            date: chosenDateStr ?? undefined,
            slot: slot ?? undefined,
          },
        }
      );
    }

    const pending: PendingConfirmation = {
      action: 'reattempt',
      date: chosenDateStr,
      slot,
      note: 'Rescheduled via WhatsApp NDR Rescue agent',
    };
    return emitReply(
      buildConfirmationPrompt(pending, lang),
      { intent: 'reattempt', awaitingConfirm: true },
      { ...tokenPatch, status: 'awaiting_confirm', pendingConfirmation: pending }
    );
  }

  // 10. General clarification (use LLM reply if available, else polite prompt)
  const fallbackClarify =
    llmReply ||
    (lang === 'hi'
      ? 'कृपया बताएं: क्या आप नई डिलीवरी तारीख/स्लॉट, पता अपडेट, ऑनलाइन भुगतान लिंक, या ऑर्डर वापसी (RTO) चाहते हैं?'
      : lang === 'hinglish'
        ? 'Please batayein: kya aap re-attempt slot, address update, online prepaid link, ya return (RTO) chahte hain?'
        : lang === 'ta'
          ? 'தயவுசெய்து தெரிவிக்கவும்: மீண்டும் டெலிவரி நேரம், முகவரி மாற்றம், ஆன்லைன் கட்டணம் அல்லது ரத்து (RTO) — எதை விரும்புகிறீர்கள்?'
          : 'Could you let me know how you would like to proceed — schedule a re-attempt slot, update your address, switch to prepaid, or confirm a return (RTO)?');

  return emitReply(
    fallbackClarify,
    { intent: 'clarify' },
    { ...tokenPatch, status: 'awaiting_customer' }
  );
}


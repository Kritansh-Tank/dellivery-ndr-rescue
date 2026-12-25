import type { DeliverySlot, SupportedLanguage } from '@shared/types';
import { calculateLlmCostInr } from './cost';
import { buildSystemPrompt } from './prompts';
import type { BrandConfigDto } from '@shared/types';
import { getValidIstDates } from './dates';

export type LlmIntent =
  | 'reattempt'
  | 'address_update'
  | 'prepaid'
  | 'rto'
  | 'opt_out'
  | 'close_politely'
  | 'redirect'
  | 'no_promise'
  | 'clarify';

export interface LlmStructuredResult {
  intent: LlmIntent;
  language: SupportedLanguage;
  dayOffset?: number | null;
  explicitDate?: string | null;
  slot?: DeliverySlot | null;
  line1?: string | null;
  landmark?: string | null;
  pincode?: string | null;
  rtoReason?: string | null;
  reply: string;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  costInr: number;
  modelUsed: string;
}

export interface LlmRequest {
  brand: string;
  brandConfig: BrandConfigDto;
  reasonCode: string;
  language: SupportedLanguage;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  latestCustomerTextRedacted: string;
  baseNowMs?: number;
}

export interface LlmProviderConfig {
  provider: 'groq' | 'mock';
  apiKey?: string;
  baseUrl?: string;
  primaryModel?: string;
  fallbackModels?: string[];
  fetchFn?: typeof fetch;
}

const RESPONSE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'intent',
    'language',
    'dayOffset',
    'explicitDate',
    'slot',
    'line1',
    'landmark',
    'pincode',
    'rtoReason',
    'reply',
  ],
  properties: {
    intent: {
      type: 'string',
      enum: [
        'reattempt',
        'address_update',
        'prepaid',
        'rto',
        'opt_out',
        'close_politely',
        'redirect',
        'no_promise',
        'clarify',
      ],
    },
    language: { type: 'string', enum: ['en', 'hinglish', 'hi', 'ta'] },
    dayOffset: { type: ['integer', 'null'] },
    explicitDate: { type: ['string', 'null'] },
    slot: { type: ['string', 'null'], enum: ['morning', 'afternoon', 'evening', null] },
    line1: { type: ['string', 'null'] },
    landmark: { type: ['string', 'null'] },
    pincode: { type: ['string', 'null'] },
    rtoReason: { type: ['string', 'null'] },
    reply: { type: 'string' },
  },
};

function normalizeGroqResult(
  raw: Record<string, unknown>,
  fallbackLang: SupportedLanguage,
  modelUsed: string,
  inputTokens: number,
  outputTokens: number,
  cachedTokens: number
): LlmStructuredResult {
  const validIntents = new Set<LlmIntent>([
    'reattempt',
    'address_update',
    'prepaid',
    'rto',
    'opt_out',
    'close_politely',
    'redirect',
    'no_promise',
    'clarify',
  ]);
  const validLangs = new Set<SupportedLanguage>(['en', 'hinglish', 'hi', 'ta']);
  const validSlots = new Set<DeliverySlot>(['morning', 'afternoon', 'evening']);

  const intent = validIntents.has(raw.intent as LlmIntent) ? (raw.intent as LlmIntent) : 'clarify';
  const language = validLangs.has(raw.language as SupportedLanguage)
    ? (raw.language as SupportedLanguage)
    : fallbackLang;
  const slot = validSlots.has(raw.slot as DeliverySlot) ? (raw.slot as DeliverySlot) : null;

  return {
    intent,
    language,
    dayOffset: typeof raw.dayOffset === 'number' ? raw.dayOffset : null,
    explicitDate: typeof raw.explicitDate === 'string' ? raw.explicitDate : null,
    slot,
    line1: typeof raw.line1 === 'string' ? raw.line1 : null,
    landmark: typeof raw.landmark === 'string' ? raw.landmark : null,
    pincode: typeof raw.pincode === 'string' ? raw.pincode : null,
    rtoReason: typeof raw.rtoReason === 'string' ? raw.rtoReason : null,
    reply: typeof raw.reply === 'string' && raw.reply.trim() ? raw.reply.trim() : '',
    inputTokens,
    outputTokens,
    cachedTokens,
    costInr: calculateLlmCostInr(modelUsed, inputTokens, outputTokens, cachedTokens),
    modelUsed,
  };
}

export async function callGroqWithFallback(
  req: LlmRequest,
  cfg: LlmProviderConfig
): Promise<LlmStructuredResult> {
  if (cfg.provider === 'mock' || !cfg.apiKey) {
    return {
      intent: 'clarify',
      language: req.language,
      reply: '',
      inputTokens: 0,
      outputTokens: 0,
      cachedTokens: 0,
      costInr: 0,
      modelUsed: 'mock',
    };
  }

  const baseUrl = (cfg.baseUrl ?? 'https://api.groq.com/openai/v1').replace(/\/+$/, '');
  const primary = cfg.primaryModel ?? 'openai/gpt-oss-120b';
  const fallbacks = (cfg.fallbackModels ?? ['openai/gpt-oss-20b']).filter((m) => m && m !== primary);
  const modelsToTry = [primary, ...fallbacks];
  const fetchFn = cfg.fetchFn ?? ((input, init) => fetch(input, init));

  const validDates = getValidIstDates(req.baseNowMs ?? Date.now()).map((d) => `${d.dateStr} (${d.label})`);
  const systemPrompt = buildSystemPrompt({
    brand: req.brand,
    brandConfig: req.brandConfig,
    reasonCode: req.reasonCode,
    language: req.language,
    validDates,
  });

  const messages = [
    { role: 'system', content: systemPrompt },
    ...req.history.slice(-6),
    { role: 'user', content: req.latestCustomerTextRedacted },
  ];

  let lastError = 'No Groq models succeeded';

  for (const model of modelsToTry) {
    const supportsStrictSchema = model.startsWith('openai/gpt-oss-');
    const body: Record<string, unknown> = {
      model,
      messages,
      temperature: 0.2,
      max_tokens: 450,
      response_format: supportsStrictSchema
        ? {
            type: 'json_schema',
            json_schema: {
              name: 'ndr_turn',
              strict: true,
              schema: RESPONSE_SCHEMA,
            },
          }
        : { type: 'json_object' },
    };

    if (supportsStrictSchema) {
      body.reasoning_effort = 'low';
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12_000);
      const res = await fetchFn(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!res.ok) {
        const text = await res.text().catch(() => '');
        lastError = `Groq ${model} HTTP ${res.status}: ${text.slice(0, 180)}`;
        if (res.status === 429 || res.status >= 500 || res.status === 404 || res.status === 400) {
          continue;
        }
        throw new Error(lastError);
      }

      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: {
          prompt_tokens?: number;
          completion_tokens?: number;
          prompt_tokens_details?: { cached_tokens?: number };
        };
      };

      const content = json.choices?.[0]?.message?.content;
      if (!content) {
        lastError = `Groq ${model} returned empty content`;
        continue;
      }

      const parsed = JSON.parse(content) as Record<string, unknown>;
      const inputTokens = json.usage?.prompt_tokens ?? 0;
      const outputTokens = json.usage?.completion_tokens ?? 0;
      const cachedTokens = json.usage?.prompt_tokens_details?.cached_tokens ?? 0;

      return normalizeGroqResult(parsed, req.language, model, inputTokens, outputTokens, cachedTokens);
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  throw new Error(lastError);
}


// Pricing table for Groq models (USD per 1M tokens) converted to INR
// Reference FX: 1 USD = 85 INR (conservative planning rate)
export const USD_TO_INR = 85;

export interface ModelPricing {
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
  cachedInputPerMillionUsd: number;
}

export const MODEL_PRICING: Record<string, ModelPricing> = {
  'openai/gpt-oss-120b': {
    inputPerMillionUsd: 0.33,
    outputPerMillionUsd: 0.71,
    cachedInputPerMillionUsd: 0.17,
  },
  'openai/gpt-oss-20b': {
    inputPerMillionUsd: 0.17,
    outputPerMillionUsd: 0.36,
    cachedInputPerMillionUsd: 0.09,
  },
  'qwen/qwen3.8-27b': {
    inputPerMillionUsd: 0.80,
    outputPerMillionUsd: 4.00,
    cachedInputPerMillionUsd: 0.40,
  },
  mock: {
    inputPerMillionUsd: 0,
    outputPerMillionUsd: 0,
    cachedInputPerMillionUsd: 0,
  },
};

// Estimated WhatsApp utility conversation cost (Meta India rate ~₹0.12/conv)
export const WHATSAPP_SESSION_COST_INR = 0.12;

export function calculateLlmCostInr(
  model: string,
  inputTokens: number,
  outputTokens: number,
  cachedTokens = 0
): number {
  const pricing = MODEL_PRICING[model] ?? MODEL_PRICING['openai/gpt-oss-120b'];
  const nonCachedIn = Math.max(0, inputTokens - cachedTokens);
  const usd =
    (nonCachedIn / 1_000_000) * pricing.inputPerMillionUsd +
    (cachedTokens / 1_000_000) * pricing.cachedInputPerMillionUsd +
    (outputTokens / 1_000_000) * pricing.outputPerMillionUsd;
  return Number((usd * USD_TO_INR).toFixed(6));
}


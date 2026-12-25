export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;

  // Vars (wrangler.jsonc)
  TMS_BASE_URL: string;
  LLM_PROVIDER?: string;
  GROQ_BASE_URL?: string;
  GROQ_MODEL?: string;
  GROQ_FALLBACK_MODELS?: string;
  ENABLE_EVAL_HOOKS?: string;
  DEFAULT_OPS_CONTACT?: string;

  // Secrets (.dev.vars / wrangler secret put)
  TMS_API_KEY?: string;
  GROQ_API_KEY?: string;
  TWILIO_ACCOUNT_SID?: string;
  TWILIO_AUTH_TOKEN?: string;
  TWILIO_FROM_NUMBER?: string;
  TWILIO_VOICE_WEBHOOK_URL?: string;
  TWILIO_TEST_TO_NUMBER?: string;
}


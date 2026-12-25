const INDIAN_PHONE_REGEX = /(?<!\d)(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/g;
const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const OTP_REGEX = /(\b(?:otp|verification\s*code|passcode)\s*[:=-]?\s*)\d{4,6}\b/gi;

const SENSITIVE_KEYS = new Set([
  'phone',
  'customerphone',
  'customer_phone',
  'mobile',
  'addressline1',
  'address_line1',
  'line1_original',
  'tmsapikey',
  'tms_api_key',
  'tmsapikeyref',
  'tms_api_key_ref',
  'authorization',
  'apikey',
  'api_key',
  'groq_api_key',
  'token',
  'auth_token',
]);

export function maskPhone(phone: string | null | undefined): string {
  if (!phone) return '******';
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return '******';
  return `${'*'.repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
}

export function redactPiiText(text: string): string {
  if (!text) return text;
  return text
    .replace(INDIAN_PHONE_REGEX, '[PHONE_REDACTED]')
    .replace(EMAIL_REGEX, '[EMAIL_REDACTED]')
    .replace(OTP_REGEX, '$1[OTP_REDACTED]');
}

export function redactForLlm(
  text: string,
  knownSensitiveValues: Array<string | null | undefined> = []
): string {
  let out = redactPiiText(text);
  for (const val of knownSensitiveValues) {
    if (!val) continue;
    const trimmed = val.trim();
    if (trimmed.length >= 6) {
      out = out.split(trimmed).join('[REDACTED]');
    }
    const digitsOnly = trimmed.replace(/\D/g, '');
    if (digitsOnly.length >= 10) {
      const last10 = digitsOnly.slice(-10);
      out = out.split(last10).join('[PHONE_REDACTED]');
    }
  }
  return out;
}

export function redactObject(value: unknown, depth = 0): unknown {
  if (depth > 8 || value === null || value === undefined) return value;
  if (typeof value === 'string') return redactPiiText(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.map((item) => redactObject(item, depth + 1));
  if (typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      const normalized = key.toLowerCase();
      if (SENSITIVE_KEYS.has(normalized)) {
        if (typeof val === 'string' && normalized.includes('phone')) {
          result[key] = maskPhone(val);
        } else {
          result[key] = '[REDACTED]';
        }
      } else {
        result[key] = redactObject(val, depth + 1);
      }
    }
    return result;
  }
  return String(value);
}

export function assertNoPiiLeak(
  promptText: string,
  forbiddenValues: Array<string | null | undefined>
): { clean: boolean; leaked: string[] } {
  const leaked: string[] = [];
  for (const val of forbiddenValues) {
    if (!val) continue;
    const trimmed = val.trim();
    if (trimmed.length >= 6 && promptText.includes(trimmed)) {
      leaked.push(trimmed.slice(0, 3) + '***');
    }
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length >= 10 && promptText.includes(digits.slice(-10))) {
      leaked.push('phone_digits');
    }
  }
  const phoneMatches = promptText.match(INDIAN_PHONE_REGEX);
  if (phoneMatches && phoneMatches.length > 0) {
    leaked.push('phone_pattern');
  }
  return { clean: leaked.length === 0, leaked };
}


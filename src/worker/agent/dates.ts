import type { DeliverySlot, SupportedLanguage } from '@shared/types';

export interface IstDateInfo {
  dateStr: string; // YYYY-MM-DD in Asia/Kolkata
  dayOfWeek: number; // 0 = Sunday, 6 = Saturday
  isSunday: boolean;
  label: string;
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export function getIstDateInfo(baseNowMs: number, offsetDays = 0): IstDateInfo {
  // Shift epoch by +5:30 and read UTC calendar components to guarantee IST date math
  const shifted = new Date(baseNowMs + IST_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth();
  const day = shifted.getUTCDate() + offsetDays;
  const target = new Date(Date.UTC(year, month, day));

  const yyyy = target.getUTCFullYear();
  const mm = String(target.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(target.getUTCDate()).padStart(2, '0');
  const dow = target.getUTCDay();
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  return {
    dateStr: `${yyyy}-${mm}-${dd}`,
    dayOfWeek: dow,
    isSunday: dow === 0,
    label: `${dayNames[dow]}, ${dd} ${monthNames[target.getUTCMonth()]}`,
  };
}

export function getValidIstDates(baseNowMs = Date.now()): IstDateInfo[] {
  const valid: IstDateInfo[] = [];
  for (let offset = 0; offset <= 3; offset++) {
    const info = getIstDateInfo(baseNowMs, offset);
    if (!info.isSunday) valid.push(info);
  }
  return valid;
}

export function validateIstReattemptDate(
  dateStr: string,
  baseNowMs = Date.now()
): { valid: boolean; reason?: 'format' | 'sunday' | 'out_of_range'; suggestedDate?: IstDateInfo } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return { valid: false, reason: 'format', suggestedDate: getValidIstDates(baseNowMs)[0] };
  }

  for (let offset = 0; offset <= 3; offset++) {
    const info = getIstDateInfo(baseNowMs, offset);
    if (info.dateStr === dateStr) {
      if (info.isSunday) {
        const nextValid =
          offset < 3
            ? getIstDateInfo(baseNowMs, offset + 1)
            : getValidIstDates(baseNowMs).slice(-1)[0];
        return { valid: false, reason: 'sunday', suggestedDate: nextValid };
      }
      return { valid: true };
    }
  }

  return {
    valid: false,
    reason: 'out_of_range',
    suggestedDate: getValidIstDates(baseNowMs)[0],
  };
}

export function parseSlotFromText(text: string): DeliverySlot | null {
  const t = text.toLowerCase();
  // Check explicit numeric clock times FIRST so "2:30 pm" -> afternoon (not evening!)
  const clock12 = t.match(/\b(1[0-2]|0?[1-9])(?::[0-5]\d)?\s*(am|pm)\b/);
  if (clock12) {
    let hour = Number(clock12[1]);
    const mer = clock12[2];
    if (mer === 'pm' && hour !== 12) hour += 12;
    if (mer === 'am' && hour === 12) hour = 0;
    if (hour >= 6 && hour < 13) return 'morning';
    if (hour >= 13 && hour < 17) return 'afternoon';
    if (hour >= 17 && hour <= 22) return 'evening';
  }
  if (/\b(?:morning|subah)\b/.test(t) || /(?:सुबह|सवेरे|காலை)/.test(text)) {
    return 'morning';
  }
  if (/\b(?:afternoon|dopahar|dopeher|noon|midday)\b/.test(t) || /(?:दोपहर|மதியம்)/.test(text)) {
    return 'afternoon';
  }
  if (/\b(?:evening|shaam|sham|night)\b/.test(t) || /(?:शाम|संध्या|மாலை)/.test(text)) {
    return 'evening';
  }
  return null;
}

export function parseDayOffsetFromText(text: string): number | null {
  const t = text.toLowerCase();
  // Check "day after tomorrow" BEFORE "tomorrow"
  if (
    /\b(?:day\s+after\s+tomorrow|parso|parson|2\s*days)\b/.test(t) ||
    /(?:परसों|நாளை\s*மறுநாள்)/.test(text)
  ) {
    return 2;
  }
  if (
    /\b(?:tomorrow|tmrw|tmr|kal|next\s*day)\b/.test(t) ||
    /(?:कल|நாளை)/.test(text)
  ) {
    return 1;
  }
  if (/\b(?:in\s*3\s*days|after\s*3\s*days|3\s*days\s*later|tarso)\b/.test(t) || /(?:तरसों|3\s*நாட்கள்)/.test(text)) {
    return 3;
  }
  if (/\b(?:today|aaj)\b/.test(t) || /(?:आज|இன்று)/.test(text)) {
    return 0;
  }
  return null;
}

export function parseExplicitIsoDate(text: string): string | null {
  const m = text.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  return m ? m[1] : null;
}

export function formatSlotLabel(slot: DeliverySlot, lang: SupportedLanguage): string {
  const map: Record<SupportedLanguage, Record<DeliverySlot, string>> = {
    en: { morning: 'morning (9 AM–1 PM)', afternoon: 'afternoon (1 PM–5 PM)', evening: 'evening (5 PM–9 PM)' },
    hinglish: { morning: 'subah (9 AM–1 PM)', afternoon: 'dopahar (1 PM–5 PM)', evening: 'shaam (5 PM–9 PM)' },
    hi: { morning: 'सुबह (9 AM–1 PM)', afternoon: 'दोपहर (1 PM–5 PM)', evening: 'शाम (5 PM–9 PM)' },
    ta: { morning: 'காலை (9 AM–1 PM)', afternoon: 'மதியம் (1 PM–5 PM)', evening: 'மாலை (5 PM–9 PM)' },
  };
  return map[lang][slot];
}

export function extractAddressDraft(text: string): {
  line1?: string;
  landmark?: string;
  pincode?: string;
} {
  // Capture explicit pincode first (including invalid 4-5 digit pincodes so we reject them!)
  let pincode: string | undefined;
  const pinLabelMatch = text.match(
    /(?:pincode|pin\s*code|pin|पिनकोड|पिन|பின்கோடு)\s*[:=-]?\s*(\d{4,7})\b/i
  );
  if (pinLabelMatch) {
    pincode = pinLabelMatch[1];
  } else {
    // Fallback: standalone 6-digit pincode (Indian pincodes start with 1-8)
    const sixDigit = text.match(/\b([1-8]\d{5})\b/);
    if (sixDigit) {
      pincode = sixDigit[1];
    } else {
      // Short correction message like "Sorry, 411021 hai" or "मன்னிக்கவும், 641012"
      const fiveDigit = text.match(/\b([1-8]\d{4})\b/);
      if (fiveDigit && /\b(?:sorry|correction|pincode|pin|पिन|பின்|மன்னிக்கவும்)\b/i.test(text)) {
        pincode = fiveDigit[1];
      }
    }
  }

  // Strip common prefixes before parsing line1 & landmark
  const body = text
    .replace(
      /^(?:the\s+address\s+is\s+wrong\.?\s*(?:it\s+is\s*)?|house\s+no\.?\s+is\s+missing\.?\s*(?:full\s+address\s*[:=-]?\s*)?|address\s+galat\s+hai\.?\s*|ghar\s+ka\s+number\s+missing\s+tha\.?\s*|wrong\s+address\.?\s*|my\s+(?:new\s+)?address\s+is\s*|full\s+address\s*[:=-]?\s*|पता\s+गलत\s+है[।.]?\s*|முகவரி\s+தவறு[।.]?\s*)/i,
      ''
    )
    .trim();

  // Only try extracting line1/landmark if message actually looks like a real address
  // (NOT merely any sentence containing a comma like "Yes, correct" or "UPI link bhej do, abhi pay karta hoon").
  const hasAddressKeyword =
    /\b(?:flat|house|plot|sector|lane|road|nagar|apartments?|apts?|colony|cross|block|street|st\.|floor|tower|enclave|vihar|marg|b-\d+|h\.?\s*no\.?)\b/i.test(
      body
    ) ||
    /(?:मकान|फ्लैट|प्लॉट|कॉलोनी|नगर|गली|रोड|अपार्टमेंट|வீடு|பிளாட்|காலனி|நகர்|தெரு|அருகில்|के\s*पास|ke\s*paas)/i.test(
      body
    );

  if (!hasAddressKeyword) {
    return { pincode };
  }

  // If no labeled pincode was matched, extract trailing pincode (including malformed 4-5 digit pins!)
  if (!pincode) {
    const trailingPin = body.match(/,\s*([1-8]\d{3,6})\s*[.।]*$/);
    if (trailingPin) {
      pincode = trailingPin[1];
    }
  }

  // Strip trailing pincode phrase (with or without explicit "pincode" label)
  const withoutPin = body
    .replace(/[,.\s]*(?:pincode|pin\s*code|pin|पिनकोड|पिन|பின்கோடு)\s*[:=-]?\s*\d{4,7}\b.*$/i, '')
    .replace(/,\s*[1-8]\d{3,6}\s*[.।]*$/, '')
    .trim();

  let landmark: string | undefined;
  let line1 = withoutPin;

  // English "near X" / "landmark X" / "opposite X"
  const enLandmark = withoutPin.match(/,?\s*(?:near|landmark|opposite|opp\.?|behind)\s+([^,]+)$/i);
  // Hinglish "X ke paas"
  const hiRomanLandmark = withoutPin.match(/,?\s*([^,]+?)\s+ke\s+paas(?:\b|[,.\s]|$).*$/i);
  // Hindi "X के पास" (do NOT use \b after Devanagari in JS regex)
  const hiLandmark = withoutPin.match(/,?\s*([^,]+?)\s*के\s*पास(?:[,.\s।]|$).*$/);
  // Tamil "X அருகில்" (do NOT use \b after Tamil in JS regex)
  const taLandmark = withoutPin.match(/,?\s*([^,]+?)\s*அருகில்(?:[,.\s]|$).*$/);

  if (taLandmark) {
    landmark = taLandmark[1].trim();
    line1 = withoutPin.slice(0, taLandmark.index).replace(/[,\s]+$/, '').trim();
  } else if (hiLandmark) {
    landmark = hiLandmark[1].trim();
    line1 = withoutPin.slice(0, hiLandmark.index).replace(/[,\s]+$/, '').trim();
  } else if (hiRomanLandmark) {
    landmark = hiRomanLandmark[1].trim();
    line1 = withoutPin.slice(0, hiRomanLandmark.index).replace(/[,\s]+$/, '').trim();
  } else if (enLandmark) {
    landmark = enLandmark[1].trim();
    line1 = withoutPin.slice(0, enLandmark.index).replace(/[,\s]+$/, '').trim();
  }

  return {
    line1: line1 || undefined,
    landmark: landmark || undefined,
    pincode,
  };
}


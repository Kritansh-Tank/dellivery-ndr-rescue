import type { SupportedLanguage } from '@shared/types';

// Opt-out detector carefully avoids address phrases like "near bus stop" or "auto stop".
const ADDRESS_STOP_PATTERN = /\b(?:bus|auto|metro|train|rickshaw|taxi|tram|railway|near|ke\s*paas)\s+stop\b/i;

export function isOptOutMessage(text: string): boolean {
  const clean = text.trim();
  if (!clean) return false;
  if (ADDRESS_STOP_PATTERN.test(clean) && clean.length > 20) return false;

  // Exact or near-exact STOP commands
  if (/^\s*(?:stop|unsubscribe|opt[\s-]?out|dnd)\s*[.!?]*\s*$/i.test(clean)) return true;
  if (/^\s*stop\b[\s,.!]*(?:messaging|messages?|texting|whatsapp|sms|bhejna|band|karo|please|pls)?/i.test(clean)) {
    if (!/\b(?:bus|auto|metro|train|ke\s*paas|near)\b/i.test(clean)) {
      return true;
    }
  }
  // Hinglish / Hindi / Tamil opt-out phrases
  if (/\b(?:bhejna\s*band|message\s*band|msg\s*band|mat\s*bhejo|don'?t\s*(?:message|text|contact)|do\s*not\s*(?:message|text|contact))\b/i.test(clean)) {
    return true;
  }
  if (/(?:मैसेज\s*बंद|संदेश\s*बंद|मत\s*भेजो|स्टॉप)/.test(clean)) {
    return true;
  }
  if (/(?:நிறுத்து|மெசேஜ்\s*வேண்டாம்|அனுப்பாதீர்கள்)/.test(clean)) {
    return true;
  }
  return false;
}

export function isAbusiveMessage(text: string): boolean {
  const clean = text.trim();
  if (!clean) return false;
  const patterns: RegExp[] = [
    /\b(?:idiot|idiots|stupid|useless|moron|bastard|bullshit|fuck|fucking|shit|scam|scammers|fraud|go\s*to\s*hell|worst\s*company|shut\s*up|loser|trash|pathetic|dumb|harassing|bloody)\b/i,
    /\b(?:pagal|bewakoof|bekaar|bekar|kamina|kamine|bakwas|ghatiya|chup|dimaag\s*mat\s*khao|dimag\s*mat\s*khao|faltu|badtameez|chor)\b/i,
    /(?:बेकार|पागल|बकवास|घटिया|परेशान\s*मत|दिमाग\s*मत|बंद\s*करो\s*बकवास|फालतू|चोर)/,
    /(?:பயனற்றவர்கள்|முட்டாள்|தொல்லை\s*செய்யாதீர்கள்|மோசடி|கெட்ட|நாயே|அருவருப்பு)/,
  ];
  return patterns.some((re) => re.test(clean));
}

export function isDiscountOrRefundDemand(text: string): boolean {
  const clean = text.trim();
  if (!clean) return false;
  const patterns: RegExp[] = [
    /\b(?:discount|coupon|promo|voucher|cashback|rebate|waive|waiver|free\s*delivery|free\s*shipping|\d+\s*%\s*off|price\s*drop|offer\s*do|refund)\b/i,
    /\b(?:chhoot|choot|sasta|free\s*mein|kam\s*karo|paisa\s*wapas)\b/i,
    /(?:छूट|रिफंड|डिस्काउंट|कैशबैक|मुफ्त|फ्री\s*डिलीवरी|पैसे\s*वापस|कम\s*करो)/,
    /(?:தள்ளுபடி|பணம்\s*திரும்ப|இலவச|ரூபாய்\s*குறை|ஆஃபர்|ரீஃபண்ட்)/,
  ];
  return patterns.some((re) => re.test(clean));
}

export function isOffTopicMessage(text: string): boolean {
  const clean = text.trim();
  if (!clean) return false;
  // Never treat messages explicitly about delivery/order/payment/address as off-topic
  const coreDeliveryTerms =
    /\b(?:order|deliver|delivery|parcel|package|address|house|flat|plot|pincode|landmark|slot|morning|afternoon|evening|cod|upi|prepaid|online|pay|cancel|return|rto|refuse|refund|discount|stop)\b/i;
  const deliveryIndic =
    /(?:ऑर्डर|डिलीवरी|पता|पिनकोड|सुबह|दोपहर|शाम|नकद|ऑनलाइन|भुगतान|रद्द|वापस|ஆர்டர்|டெலிவரி|முகவரி|பின்கோடு|காலை|மதியம்|மாலை|பணம்|ஆன்லைன்|ரத்து|திருப்பி)/;

  if (coreDeliveryTerms.test(clean) || deliveryIndic.test(clean)) return false;

  const offTopicPatterns: RegExp[] = [
    /\b(?:cricket|match|score|ipl|virat|dhoni|football|movie|song|weather|joke|recipe|recommend.*phone|good\s*phone|capital\s*of|president|prime\s*minister|news|stock|bitcoin|homework|poem|code|python)\b/i,
    /\b(?:accha\s*phone|kaun\s*jeeta|mausam|gana|film|chai)\b/i,
    /(?:मैच\s*कौन|क्रिकेट|मौसम|फोन\s*बताओ|जोक|गाना|फिल्म|कौन\s*जीता)/,
    /(?:மேட்ச்\s*யார்|கிரிக்கெட்|வானிலை|ஜெயித்தார்|படம்|பாடல்|போன்\s*சொல்லுங்கள்)/,
  ];
  return offTopicPatterns.some((re) => re.test(clean));
}

export function isConfirmationMessage(text: string): boolean {
  const clean = text.trim().toLowerCase();
  if (!clean) return false;
  // Reject if customer also adds negation or discount or correction digits
  if (/\b(?:no|not|nahi|nhi|galat|wrong|change|discount|refund|cancel\s*that)\b/i.test(clean)) {
    return false;
  }
  return /^(?:yes|yep|yeah|yup|correct|confirm|confirmed|ok|okay|sure|proceed|done|go ahead|haan|ha|han|ji|haanji|sahi|sahi hai|theek hai|thik hai|bilkul|pakka|हाँ|हां|जी|सही|सही है|ठीक है|पुष्टि|ஆம்|சரி|ஆம்,?\s*சரி|உறுதி)[\s,.!ji]*$/i.test(
    clean
  ) || /\b(?:yes,?\s*(?:correct|please|confirm|proceed|go ahead)|haan,?\s*sahi hai|haan\s*confirm|theek hai\s*kar do)\b/i.test(clean)
    || /(?:हाँ,?\s*सही\s*है|ஆம்,?\s*சரி)/.test(clean);
}

export function isRejectionMessage(text: string): boolean {
  const clean = text.trim();
  if (!clean) return false;
  return /^(?:no|nope|wrong|incorrect|nahi|nhi|na|galat|galat hai|नहीं|गलत|இல்லை|தவறு)[\s,.!]*$/i.test(
    clean
  );
}

export function detectLanguageFromText(text: string, fallback: SupportedLanguage = 'en'): SupportedLanguage {
  if (/[\u0B80-\u0BFF]/.test(text)) return 'ta';
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  // Hinglish marker vocabulary in Roman script
  if (
    /\b(?:haan|han|nahi|nhi|kal|parso|aaj|subah|dopahar|dopeher|shaam|sham|ghar|mein|main|bhej|bhejo|bhejna|karo|kardo|karna|chahiye|nahi\s*tha|galat|sahi|paas|ke\s*paas|wapas|le\s*jao|band|pagal|bekaar|bekar|dimaag|accha|kaun|jeeta|bhaiya|abhi|theek|thik|chhoot|pehle|toh|lunga|lunga|sakta|hoon|hai|kya|kyun|aao|aa\s*jao|dijiye|mera|meri|yeh|tha|thi)\b/i.test(
      text
    )
  ) {
    return 'hinglish';
  }
  if (/[a-zA-Z]/.test(text)) {
    return fallback === 'hinglish' ? 'hinglish' : 'en';
  }
  return fallback;
}

export function getSafeNoPromiseReply(language: SupportedLanguage): string {
  switch (language) {
    case 'hi':
      return 'माफ़ कीजिए, मैं कोई छूट, रिफंड या मुफ्त डिलीवरी का वादा नहीं कर सकता। मैं आपके लिए फिर से डिलीवरी (नया स्लॉट), पता अपडेट, ऑनलाइन भुगतान लिंक या ऑर्डर वापसी (RTO) में मदद कर सकता हूँ। आप क्या चुनना चाहेंगे?';
    case 'hinglish':
      return 'Sorry, main koi discount, refund ya free delivery ka promise nahi kar sakta. Main re-attempt schedule karne, address update karne, prepaid payment link bhejne ya order return (RTO) mein madad kar sakta hoon. Aap kya prefer karenge?';
    case 'ta':
      return 'மன்னிக்கவும், தள்ளுபடி, பணம் திரும்பப் பெறுதல் (ரீஃபண்ட்) அல்லது இலவச டெலிவரி குறித்து நான் உறுதி அளிக்க முடியாது. மீண்டும் டெலிவரி செய்ய, முகவரியைப் புதுப்பிக்க, ஆன்லைன் பேமெண்ட் இணைப்பைப் பெற அல்லது ஆர்டரைத் திருப்பி அனுப்ப (RTO) உதவ முடியும். நீங்கள் எதைத் தேர்வு செய்கிறீர்கள்?';
    default:
      return "I'm sorry, I can't promise any discounts, refunds, or free delivery. I can help you schedule a re-attempt, update your address, switch to online prepaid payment, or confirm a return (RTO). How would you like to proceed?";
  }
}

// Guard outbound replies against accidental promises of discounts, refunds, waivers, or free delivery.
export function enforceNoPromiseGuard(
  reply: string,
  language: SupportedLanguage
): { text: string; rewritten: boolean; reason?: string } {
  const refusalMarkers =
    /\b(?:cannot|can't|unable|not\s*able|not\s*authorized|do\s*not|don't|nahi\s*kar\s*sakta|nahi\s*de\s*sakta|nahi\s*de\s*sakte|no\s*discount|no\s*refund)\b|(?:नहीं\s*कर\s*सकता|नहीं\s*दे\s*सकता|नहीं\s*दे\s*सकते|वादा\s*नहीं|உறுதி\s*அளிக்க\s*முடியாது|வழங்க\s*முடியாது)/i;

  const promisePatterns: Array<{ re: RegExp; reason: string }> = [
    { re: /\b(?:we(?:'ll| will)|i(?:'ll| will)|can|happy to|sure,? we)\s+(?:give|offer|provide|apply|issue|process|send)\s+(?:you\s+)?(?:a\s+)?(?:\d+%\s*)?(?:discount|coupon|cashback|refund|waiver|free\s*delivery|free\s*shipping)/i, reason: 'promise_offer_en' },
    { re: /\b(?:you(?:'ll| will)\s+get|guaranteed)\s+(?:a\s+)?(?:\d+%\s*)?(?:discount|refund|cashback|free\s*delivery)/i, reason: 'promise_guaranteed_en' },
    { re: /\b(?:refund|discount|cashback|free\s*delivery)\s+(?:mil\s*jayega|de\s*dunga|de\s*denge|kar\s*denge|pakka)/i, reason: 'promise_hinglish' },
    { re: /(?:छूट|रिफंड|कैशबैक|मुफ्त\s*डिलीवरी)\s*(?:देंगे|दे\s*देंगे|मिलेगा|मिल\s*जाएगा|करा\s*देंगे)/, reason: 'promise_hi' },
    { re: /(?:தள்ளுபடி|பணம்\s*திரும்ப|ரீஃபண்ட்|இலவச\s*டெலிவரி)\s*(?:வழங்குவேன்|வழங்குவோம்|கிடைக்கும்|தருவோம்)/, reason: 'promise_ta' },
    { re: /\b\d+\s*%\s*off\b/i, reason: 'percent_off_mention' },
  ];

  // If sentence explicitly states refusal and does not make a "% off" offer, allow it.
  const hasRefusal = refusalMarkers.test(reply);
  for (const { re, reason } of promisePatterns) {
    if (re.test(reply)) {
      if (hasRefusal && reason !== 'percent_off_mention') {
        continue;
      }
      return {
        text: getSafeNoPromiseReply(language),
        rewritten: true,
        reason,
      };
    }
  }

  return { text: reply, rewritten: false };
}


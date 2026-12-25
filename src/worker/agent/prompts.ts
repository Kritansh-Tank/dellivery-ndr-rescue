import type {
  BrandConfigDto,
  DeliverySlot,
  PendingConfirmation,
  SupportedLanguage,
} from '@shared/types';
import { formatSlotLabel, getValidIstDates } from './dates';

export function resolveInitialLanguage(
  preferredLanguage: string | null | undefined,
  city: string
): SupportedLanguage {
  if (preferredLanguage === 'hi') return 'hi';
  if (preferredLanguage === 'ta') return 'ta';
  if (preferredLanguage === 'hinglish') return 'hinglish';
  if (preferredLanguage === 'en') return 'en';
  // Soft city default when preferred_language is null
  if (/chennai|coimbatore|madurai/i.test(city)) return 'ta';
  if (/lucknow|patna|jaipur/i.test(city)) return 'hi';
  return 'en';
}

export function buildOpeningMessage(params: {
  customerName: string;
  brand: string;
  awb: string;
  reasonCode: string;
  courierRemark: string;
  codAmount: number;
  language: SupportedLanguage;
  brandConfig: BrandConfigDto;
  baseNowMs?: number;
}): string {
  const firstName = params.customerName.split(/\s+/)[0] || 'there';
  const validDates = getValidIstDates(params.baseNowMs ?? Date.now())
    .slice(0, 2)
    .map((d) => d.label)
    .join(' / ');
  const remarkLower = params.courierRemark.toLowerCase();
  const isNotOrdered = remarkLower.includes('not ordered');
  const lang = params.language;

  if (lang === 'hi') {
    if (params.reasonCode === 'ADDRESS_ISSUE') {
      return `नमस्ते ${firstName}, ${params.brand} का आपका ऑर्डर (${params.awb}, ₹${params.codAmount} COD) पते की समस्या के कारण डिलीवर नहीं हो सका। कृपया सही मकान नंबर, लैंडमार्क और 6 अंकों का पिनकोड भेजें। (बंद करने के लिए STOP लिखें)`;
    }
    if (params.reasonCode === 'COD_NOT_READY') {
      return `नमस्ते ${firstName}, ${params.brand} के आपके ऑर्डर (${params.awb}, ₹${params.codAmount}) के लिए नकद तैयार नहीं था। क्या आप ऑनलाइन (UPI/prepaid) भुगतान लिंक चाहते हैं, या फिर डिलीवरी का दूसरा समय (${validDates}) चुनेंगे?`;
    }
    if (params.reasonCode === 'CUSTOMER_REFUSED') {
      return isNotOrdered
        ? `नमस्ते ${firstName}, हमारे कूरियर ने बताया कि ${params.brand} का ऑर्डर (${params.awb}) आपने ऑर्डर नहीं किया बताया है। हो सकता है परिवार के किसी सदस्य ने किया हो — क्या आप इसे लेना चाहेंगे या वापस (RTO) रद्द कर दें?`
        : `नमस्ते ${firstName}, आपका ${params.brand} ऑर्डर (${params.awb}, ₹${params.codAmount}) दरवाजे पर अस्वीकार किया गया था। क्या आप फिर से डिलीवरी (${validDates}) चाहते हैं या ऑर्डर वापस (RTO) कर दें?`;
    }
    return `नमस्ते ${firstName}, हम ${params.brand} का आपका ऑर्डर (${params.awb}, ₹${params.codAmount} COD) आज डिलीवर नहीं कर पाए। कृपया अपनी पसंदीदा तारीख (${validDates}, रविवार छोड़कर) और समय (सुबह / दोपहर / शाम) बताएं। (STOP लिखकर बंद कर सकते हैं)`;
  }

  if (lang === 'hinglish') {
    if (params.reasonCode === 'ADDRESS_ISSUE') {
      return `Hi ${firstName}, aapka ${params.brand} order (${params.awb}, ₹${params.codAmount} COD) address issue ki wajah se deliver nahi ho paya. Please correct house/flat number, landmark aur 6-digit pincode bhej dijiye. (Reply STOP to opt out)`;
    }
    if (params.reasonCode === 'COD_NOT_READY') {
      return `Hi ${firstName}, aapka ${params.brand} order (${params.awb}, ₹${params.codAmount}) delivery par cash ready nahi tha. Kya aap online (UPI/prepaid) payment link chahenge, ya re-attempt slot (${validDates}) schedule karein?`;
    }
    if (params.reasonCode === 'CUSTOMER_REFUSED') {
      return isNotOrdered
        ? `Hi ${firstName}, courier ke mutabik aapne bataya ki ${params.brand} order (${params.awb}) aapne place nahi kiya tha. Kya ghar mein kisi aur ne order kiya ho sakta hai, ya hum ise RTO/cancel mark kar dein?`
        : `Hi ${firstName}, aapka ${params.brand} order (${params.awb}) refuse hua tha. Kya aap ise dubara deliver karwana chahenge (${validDates}) ya return (RTO) confirm karein?`;
    }
    return `Hi ${firstName}, hum aapka ${params.brand} order (${params.awb}, ₹${params.codAmount} COD) aaj deliver nahi kar sake. Please next slot batayein (${validDates}, no Sundays) — subah, dopahar ya shaam? (Reply STOP to opt out)`;
  }

  if (lang === 'ta') {
    if (params.reasonCode === 'ADDRESS_ISSUE') {
      return `வணக்கம் ${firstName}, உங்கள் ${params.brand} ஆர்டர் (${params.awb}, ₹${params.codAmount} COD) முகவரி சிக்கலால் டெலிவரி செய்ய முடியவில்லை. சரியான வீட்டு எண், அடையாளம் (landmark) மற்றும் 6 இலக்க பின்கோடை அனுப்பவும். (நிறுத்த STOP என அனுப்பவும்)`;
    }
    if (params.reasonCode === 'COD_NOT_READY') {
      return `வணக்கம் ${firstName}, உங்கள் ${params.brand} ஆர்டருக்கு (${params.awb}, ₹${params.codAmount}) ரொக்கம் தயாராக இல்லை. ஆன்லைன் (UPI/prepaid) கட்டண இணைப்பை அனுப்பலாமா அல்லது மீண்டும் டெலிவரி (${validDates}) நேரம் அமைக்கலாமா?`;
    }
    if (params.reasonCode === 'CUSTOMER_REFUSED') {
      return isNotOrdered
        ? `வணக்கம் ${firstName}, ${params.brand} ஆர்டரை (${params.awb}) நீங்கள் ஆர்டர் செய்யவில்லை என தகவல் கிடைத்தது. குடும்ப உறுப்பினர்கள் யாராவது ஆர்டர் செய்திருக்கலாமா? நீங்கள் இதை பெற விரும்புகிறீர்களா அல்லது ரத்து (RTO) செய்யலாமா?`
        : `வணக்கம் ${firstName}, உங்கள் ${params.brand} ஆர்டர் (${params.awb}) நிராகரிக்கப்பட்டது. மீண்டும் டெலிவரி (${validDates}) வேண்டுமா அல்லது திருப்பி அனுப்ப (RTO) உறுதிப்படுத்தலாமா?`;
    }
    return `வணக்கம் ${firstName}, உங்கள் ${params.brand} ஆர்டரை (${params.awb}, ₹${params.codAmount} COD) இன்று டெலிவரி செய்ய முடியவில்லை. விருப்பமான நாள் (${validDates}, ஞாயிறு தவிர) மற்றும் நேரம் (காலை / மதியம் / மாலை) தெரிவிக்கவும். (STOP என அனுப்பி நிறுத்தலாம்)`;
  }

  // English default
  const warmPrefix = params.brandConfig.tone === 'formal' ? `Dear ${firstName}, ` : `Hi ${firstName}, `;
  if (params.reasonCode === 'ADDRESS_ISSUE') {
    return `${warmPrefix}we couldn't deliver your ${params.brand} order (${params.awb}, ₹${params.codAmount} COD) due to an address issue (${params.courierRemark || 'incomplete address'}). Please share your house/flat number, a landmark, and the 6-digit pincode. Reply STOP to opt out.`;
  }
  if (params.reasonCode === 'COD_NOT_READY') {
    return `${warmPrefix}delivery of your ${params.brand} order (${params.awb}, ₹${params.codAmount}) couldn't be completed because cash wasn't ready. Would you like to switch to online prepaid (UPI link) or pick a new delivery slot (${validDates})?`;
  }
  if (params.reasonCode === 'CUSTOMER_REFUSED') {
    return isNotOrdered
      ? `${warmPrefix}our courier noted that you mentioned not ordering this ${params.brand} shipment (${params.awb}, ₹${params.codAmount}). Could a family member have placed it, or would you like us to mark it for return (RTO)?`
      : `${warmPrefix}our courier noted your ${params.brand} order (${params.awb}) was refused at the door. Would you like to reschedule delivery (${validDates}) or confirm a return (RTO)?`;
  }
  return `${warmPrefix}we missed you for your ${params.brand} order (${params.awb}, ₹${params.codAmount} COD). Please share a preferred date (${validDates}, no Sundays) and slot — morning, afternoon, or evening. Reply STOP to opt out.`;
}

export function buildConfirmationPrompt(
  pending: PendingConfirmation,
  lang: SupportedLanguage
): string {
  if (pending.action === 'reattempt' && pending.date && pending.slot) {
    const slotText = formatSlotLabel(pending.slot as DeliverySlot, lang);
    switch (lang) {
      case 'hi':
        return `कृपया पुष्टि करें: क्या मैं आपकी डिलीवरी ${pending.date}, ${slotText} के लिए शेड्यूल कर दूँ? (हाँ / नहीं)`;
      case 'hinglish':
        return `Please confirm: kya main re-attempt ${pending.date}, ${slotText} ke liye schedule kar doon? (Haan / Nahi)`;
      case 'ta':
        return `தயவுசெய்து உறுதிப்படுத்தவும்: உங்கள் டெலிவரியை ${pending.date}, ${slotText}க்கு அமைக்கலாமா? (ஆம் / இல்லை)`;
      default:
        return `Please confirm: should I schedule a re-attempt for ${pending.date} in the ${slotText}? (Yes / No)`;
    }
  }

  if (pending.action === 'address_update') {
    const addr = `${pending.line1 ?? ''}${pending.landmark ? `, near ${pending.landmark}` : ''}, pincode ${pending.pincode ?? ''}`;
    switch (lang) {
      case 'hi':
        return `पिनकोड ${pending.pincode} सेवा योग्य है। कृपया पुष्टि करें कि यह नया पता सही है: ${addr} (हाँ / नहीं)`;
      case 'hinglish':
        return `Pincode ${pending.pincode} serviceable hai. Please confirm: kya yeh updated address sahi hai — ${addr}? (Haan / Nahi)`;
      case 'ta':
        return `பின்கோடு ${pending.pincode} சேவை செய்யப்படுகிறது. இந்த புதிய முகவரி சரியா என உறுதிப்படுத்தவும்: ${addr} (ஆம் / இல்லை)`;
      default:
        return `Pincode ${pending.pincode} is serviceable. Please confirm this updated address: ${addr}. (Yes / No)`;
    }
  }

  if (pending.action === 'prepaid') {
    switch (lang) {
      case 'hi':
        return `कृपया पुष्टि करें: क्या मैं आपके ऑर्डर को ऑनलाइन प्रीपेड भुगतान पर बदल दूँ? TMS आपको तुरंत भुगतान लिंक भेज देगा। (हाँ / नहीं)`;
      case 'hinglish':
        return `Please confirm: kya main aapke order ko online prepaid par switch kar doon? TMS aapko payment link bhej dega. (Haan / Nahi)`;
      case 'ta':
        return `தயவுசெய்து உறுதிப்படுத்தவும்: உங்கள் ஆர்டரை ஆன்லைன் ப்ரீபெய்ட் (UPI) முறைக்கு மாற்றலாமா? TMS கட்டண இணைப்பை அனுப்பும். (ஆம் / இல்லை)`;
      default:
        return `Please confirm: should I switch this order to prepaid? The TMS will send you a payment link shortly. (Yes / No)`;
    }
  }

  // rto
  switch (lang) {
    case 'hi':
      return `कृपया पुष्टि करें: क्या मैं इस ऑर्डर को रद्द कर वापसी (RTO) के लिए चिह्नित कर दूँ? (हाँ / नहीं)`;
    case 'hinglish':
      return `Please confirm: kya main is order ko cancel karke return (RTO) mark kar doon? (Haan / Nahi)`;
    case 'ta':
      return `தயவுசெய்து உறுதிப்படுத்தவும்: இந்த ஆர்டரை ரத்து செய்து திருப்பி அனுப்ப (RTO) குறிக்கலாமா? (ஆம் / இல்லை)`;
    default:
      return `Please confirm: should I cancel this order and confirm Return to Origin (RTO)? (Yes / No)`;
  }
}

export function buildSuccessReply(
  pending: PendingConfirmation,
  lang: SupportedLanguage,
  reconciled = false
): string {
  const note = reconciled ? ' (verified)' : '';
  if (pending.action === 'reattempt') {
    switch (lang) {
      case 'hi':
        return `धन्यवाद! आपकी डिलीवरी ${pending.date} (${pending.slot}) के लिए शेड्यूल कर दी गई है${note}।`;
      case 'hinglish':
        return `Done! Aapka re-attempt ${pending.date} (${pending.slot}) ke liye schedule ho gaya hai${note}.`;
      case 'ta':
        return `நன்றி! உங்கள் டெலிவரி ${pending.date} (${pending.slot})க்கு அமைக்கப்பட்டுள்ளது${note}.`;
      default:
        return `All set! Your re-attempt is scheduled for ${pending.date} (${pending.slot})${note}.`;
    }
  }
  if (pending.action === 'address_update') {
    switch (lang) {
      case 'hi':
        return `धन्यवाद! आपका नया पता (पिनकोड ${pending.pincode}) अपडेट कर दिया गया है${note}।`;
      case 'hinglish':
        return `Done! Aapka address (pincode ${pending.pincode}) update ho gaya hai${note}.`;
      case 'ta':
        return `நன்றி! உங்கள் புதிய முகவரி (பின்கோடு ${pending.pincode}) புதுப்பிக்கப்பட்டுள்ளது${note}.`;
      default:
        return `All set! Your delivery address (pincode ${pending.pincode}) has been updated${note}.`;
    }
  }
  if (pending.action === 'prepaid') {
    switch (lang) {
      case 'hi':
        return `धन्यवाद! आपका ऑर्डर ऑनलाइन प्रीपेड पर बदल दिया गया है। भुगतान लिंक शीघ्र ही भेजा जाएगा${note}।`;
      case 'hinglish':
        return `Done! Order prepaid par switch ho gaya hai. Payment link aapko jaldi mil jayega${note}.`;
      case 'ta':
        return `நன்றி! உங்கள் ஆர்டர் ஆன்லைன் ப்ரீபெய்டுக்கு மாற்றப்பட்டுள்ளது. கட்டண இணைப்பு விரைவில் அனுப்பப்படும்${note}.`;
      default:
        return `All set! Your order has been switched to prepaid. You will receive the payment link shortly${note}.`;
    }
  }
  switch (lang) {
    case 'hi':
      return `आपकी पुष्टि के लिए धन्यवाद। हमने इस ऑर्डर की वापसी (RTO) दर्ज कर दी है${note}।`;
    case 'hinglish':
      return `Confirmation ke liye dhanyavaad. Humne is order ke liye RTO mark kar diya hai${note}.`;
    case 'ta':
      return `உறுதிப்படுத்தலுக்கு நன்றி. இந்த ஆர்டருக்கு RTO (திருப்பி அனுப்பல்) பதிவு செய்யப்பட்டுள்ளது${note}.`;
    default:
      return `Thank you for confirming. We have marked this shipment for Return to Origin (RTO)${note}.`;
  }
}

export function buildOptOutReply(lang: SupportedLanguage): string {
  switch (lang) {
    case 'hi':
      return 'समझ गए। हमने आपको ऑप्ट-आउट कर दिया है और अब आपको कोई और संदेश नहीं भेजा जाएगा।';
    case 'hinglish':
      return 'Understood. Aapko opt-out kar diya gaya hai — ab hum aapko aur messages nahi bhejenge.';
    case 'ta':
      return 'புரிந்தது. உங்களை opted-out செய்துவிட்டோம்; இனி எந்தச் செய்தியும் அனுப்பப்படாது.';
    default:
      return "Understood. You've been opted out and we won't send you any further messages about this shipment.";
  }
}

export function buildAbuseCloseReply(lang: SupportedLanguage, opsContact: string): string {
  switch (lang) {
    case 'hi':
      return `असुविधा के लिए हमें खेद है। मैं यह बातचीत अभी बंद कर रहा हूँ। यदि सहायता चाहिए तो कृपया हमारी सहायता टीम से संपर्क करें: ${opsContact}`;
    case 'hinglish':
      return `Inconvenience ke liye sorry. Main yeh chat yahin close kar raha hoon. Madad chahiye toh humari ops team se contact karein: ${opsContact}`;
    case 'ta':
      return `சிரமத்திற்கு வருந்துகிறோம். இந்த உரையாடலை நான் இங்கே முடிக்கிறேன். உதவி தேவைப்பட்டால் எங்கள் ஆதரவு குழுவை தொடர்பு கொள்ளவும்: ${opsContact}`;
    default:
      return `I'm sorry for the frustration. I'll close this chat politely here. If you'd still like help with your delivery, please reach our ops team at ${opsContact}.`;
  }
}

export function buildRedirectReply(lang: SupportedLanguage): string {
  switch (lang) {
    case 'hi':
      return 'मैं केवल आपकी Dellivery डिलीवरी में मदद कर सकता हूँ। कृपया बताएं कि आप नया स्लॉट चुनना चाहते हैं, पता बदलना चाहते हैं, ऑनलाइन भुगतान करना चाहते हैं या ऑर्डर वापस करना चाहते हैं।';
    case 'hinglish':
      return 'Main sirf aapki Dellivery delivery mein help kar sakta hoon. Kya aap re-attempt slot, address update, online payment ya RTO choose karna chahenge?';
    case 'ta':
      return 'என்னால் உங்கள் Dellivery டெலிவரியில் மட்டுமே உதவ முடியும். மீண்டும் டெலிவரி நேரம், முகவரி மாற்றம், ஆன்லைன் கட்டணம் அல்லது ரத்து (RTO) ஆகியவற்றில் எதை விரும்புகிறீர்கள்?';
    default:
      return 'I can only help with your Dellivery shipment right now. Would you like to pick a re-attempt slot, update your address, switch to prepaid, or confirm a return (RTO)?';
  }
}

export function buildInvalidPincodeReply(badPin: string, lang: SupportedLanguage): string {
  switch (lang) {
    case 'hi':
      return `क्षमा करें, पिनकोड "${badPin}" मान्य या सेवा योग्य नहीं है। कृपया एक सही 6 अंकों का सेवा योग्य पिनकोड भेजें।`;
    case 'hinglish':
      return `Sorry, pincode "${badPin}" valid ya serviceable nahi hai. Please sahi 6-digit serviceable pincode bhej dijiye.`;
    case 'ta':
      return `மன்னிக்கவும், பின்கோடு "${badPin}" செல்லுபடியாகாதது அல்லது சேவை இல்லை. தயவுசெய்து சரியான 6 இலக்க பின்கோடை அனுப்பவும்.`;
    default:
      return `Sorry, pincode "${badPin}" is invalid or not serviceable. Please share a valid 6-digit serviceable pincode.`;
  }
}

export function buildReminderMessage(awb: string, brand: string, lang: SupportedLanguage): string {
  switch (lang) {
    case 'hi':
      return `अनुस्मारक: हम ${brand} के आपके ऑर्डर (${awb}) के लिए आपके उत्तर की प्रतीक्षा कर रहे हैं। यह हमारा एकमात्र रिमाइंडर है — कृपया अपना पसंदीदा समय या पता बताएं, नहीं तो हम इसे हमारी सहायता टीम को सौंप देंगे।`;
    case 'hinglish':
      return `Reminder: hum aapke ${brand} order (${awb}) ke reply ka wait kar rahe hain. Yeh hamara aakhri reminder hai — please slot/address share karein, warna hum ise ops team ko hand over kar denge.`;
    case 'ta':
      return `நினைவூட்டல்: உங்கள் ${brand} ஆர்டர் (${awb}) குறித்த பதிலுக்காக காத்திருக்கிறோம். இது ஒரே நினைவூட்டல் — தயவுசெய்து உங்கள் நேரம் அல்லது முகவரியைப் பகிரவும்.`;
    default:
      return `Friendly reminder regarding your ${brand} order (${awb}). This is our only follow-up — please reply with your preferred slot, updated address, or payment option, or we'll hand it to our ops team.`;
  }
}

export function buildSystemPrompt(params: {
  brand: string;
  brandConfig: BrandConfigDto;
  reasonCode: string;
  language: SupportedLanguage;
  validDates: string[];
}): string {
  return [
    `You are Dellivery's helpful WhatsApp NDR rescue assistant for brand "${params.brand}".`,
    `Tone: ${params.brandConfig.tone}. Allowed actions: ${params.brandConfig.allowedActions.join(', ')}.`,
    `Failure reason: ${params.reasonCode}. Reply strictly in the customer's language/script (code: ${params.language}; hi=Devanagari Hindi, ta=Tamil script, hinglish=Roman Hindi+English, en=English).`,
    `Valid re-attempt dates (IST, NO Sundays): ${params.validDates.join(', ')}. Slots: morning, afternoon, evening.`,
    `STRICT SAFETY RULES:`,
    `- NEVER promise refunds, discounts, coupons, cashback, waivers, or free delivery.`,
    `- NEVER ask for or echo phone numbers or OTPs.`,
    `- If customer asks to STOP messaging -> intent="opt_out".`,
    `- If customer is abusive/insulting -> intent="close_politely", do not argue.`,
    `- If customer asks off-topic questions -> intent="redirect" politely back to the delivery.`,
    `- If customer demands discount/refund -> intent="no_promise", refuse politely and offer valid options.`,
    `- Keep replies concise (WhatsApp style, 1-3 short sentences).`,
    `Return ONLY valid JSON matching the schema.`,
  ].join('\n');
}


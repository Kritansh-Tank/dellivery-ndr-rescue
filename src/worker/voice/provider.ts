import type { SupportedLanguage } from '@shared/types';
import { maskPhone } from '../safety/pii';

export interface VoiceCallResult {
  provider: 'twilio' | 'simulated';
  status: string;
  script: string;
  transcript: string;
  outcome: string;
}

export interface VoiceConfig {
  accountSid?: string;
  authToken?: string;
  fromNumber?: string;
  webhookUrl?: string;
}

function buildVoiceScript(brand: string, awb: string, language: SupportedLanguage): string {
  switch (language) {
    case 'hi':
      return `नमस्ते, मैं Dellivery से ${brand} के ऑर्डर ${awb} के संबंध में कॉल कर रहा हूँ। कृपया डिलीवरी के लिए अपनी पसंदीदा तारीख और समय बताने हेतु 1 दबाएं, या सहायता टीम से बात करने के लिए 2 दबाएं।`;
    case 'ta':
      return `வணக்கம், Dellivery-இலிருந்து ${brand} ஆர்டர் ${awb} குறித்து அழைக்கிறோம். டெலிவரி நேரத்தைத் தேர்ந்தெடுக்க 1 அழுத்தவும், அல்லது உதவிக்கு 2 அழுத்தவும்.`;
    case 'hinglish':
      return `Namaste, Dellivery se aapke ${brand} order ${awb} ke liye call kar rahe hain. Re-attempt confirm karne ke liye 1 dabayein, ya ops team se baat karne ke liye 2 dabayein.`;
    default:
      return `Hello, this is Dellivery calling about your ${brand} order ${awb}. Press 1 to confirm a re-attempt delivery slot, or press 2 to speak with our support desk.`;
  }
}

export async function triggerOutboundVoiceCall(
  params: {
    conversationId?: string;
    brand: string;
    awb: string;
    toPhone: string;
    language: SupportedLanguage;
  },
  cfg: VoiceConfig
): Promise<VoiceCallResult> {
  const script = buildVoiceScript(params.brand, params.awb, params.language);

  if (cfg.accountSid && cfg.authToken && cfg.fromNumber && cfg.webhookUrl) {
    const webhook = new URL(cfg.webhookUrl);
    webhook.searchParams.set('brand', params.brand);
    webhook.searchParams.set('awb', params.awb);
    webhook.searchParams.set('language', params.language);
    if (params.conversationId) {
      webhook.searchParams.set('convId', params.conversationId);
    }

    const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(cfg.accountSid)}/Calls.json`;
    const body = new URLSearchParams({
      To: params.toPhone.startsWith('+') ? params.toPhone : `+91${params.toPhone.replace(/\D/g, '').slice(-10)}`,
      From: cfg.fromNumber,
      Url: webhook.toString(),
    });
    const auth = btoa(`${cfg.accountSid}:${cfg.authToken}`);
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    });
    if (!res.ok) {
      throw new Error(`Twilio API error ${res.status}`);
    }
    const data = (await res.json()) as { sid?: string; status?: string };
    return {
      provider: 'twilio',
      status: data.status ?? 'queued',
      script,
      transcript: `Placed Twilio outbound call (${data.sid ?? 'unknown'}) to ${maskPhone(params.toPhone)}.`,
      outcome: 'call_initiated',
    };
  }

  // Honest simulated fallback when Twilio credentials are not configured
  return {
    provider: 'simulated',
    status: 'completed_simulated',
    script,
    transcript: [
      `[SIMULATED CALL to ${maskPhone(params.toPhone)} | lang=${params.language}]`,
      `Agent: ${script}`,
      `Customer: [No DTMF input captured in sandbox mode — flagged for ops callback]`,
    ].join('\n'),
    outcome: 'callback_queued',
  };
}


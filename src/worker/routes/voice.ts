import { Hono } from 'hono';
import { createDb } from '../db';
import type { Env } from '../env';
import { buildOrchestratorDeps } from '../repository';
import type { SupportedLanguage } from '@shared/types';

export const voiceRoutes = new Hono<{ Bindings: Env }>();

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function twimlVoiceAttr(lang: SupportedLanguage): string {
  if (lang === 'hi') return 'voice="Polly.Aditi" language="hi-IN"';
  if (lang === 'ta') return 'voice="Google.ta-IN-Standard-A" language="ta-IN"';
  // Use clear Indian English voice for en & hinglish
  return 'voice="Polly.Aditi" language="en-IN"';
}

function buildPromptText(brand: string, awb: string, lang: SupportedLanguage): string {
  switch (lang) {
    case 'hi':
      return `नमस्ते, मैं Dellivery से ${brand} के ऑर्डर ${awb} के लिए कॉल कर रहा हूँ। डिलीवरी का पुनः प्रयास बुक करने के लिए 1 दबाएं। हमारी सहायता टीम से कॉल बैक के लिए 2 दबाएं।`;
    case 'ta':
      return `வணக்கம், Dellivery இலிருந்து ${brand} ஆர்டர் ${awb} குறித்து அழைக்கிறோம். மீண்டும் டெலிவரிக்கு 1 அழுத்தவும். உதவிக்கு 2 அழுத்தவும்.`;
    case 'hinglish':
      return `Namaste, Dellivery se aapke ${brand} order ${awb} ke liye call kar rahe hain. Re-attempt confirm karne ke liye 1 dabayein. Ops team callback ke liye 2 dabayein.`;
    default:
      return `Hello, this is Dellivery calling regarding your ${brand} order ${awb}. Press 1 to request a re-attempt delivery tomorrow. Press 2 to speak with our support team.`;
  }
}

async function handleTwiml(c: {
  req: { query: (k: string) => string | undefined; url: string };
  text: (body: string, status: 200, headers: Record<string, string>) => Response;
}) {
  const brand = c.req.query('brand') ?? 'your brand';
  const awb = c.req.query('awb') ?? '';
  const convId = c.req.query('convId') ?? '';
  const rawLang = c.req.query('language') ?? 'en';
  const lang: SupportedLanguage =
    rawLang === 'hi' || rawLang === 'ta' || rawLang === 'hinglish' ? rawLang : 'en';

  const origin = new URL(c.req.url).origin;
  const gatherAction = `${origin}/api/voice/gather?convId=${encodeURIComponent(convId)}&awb=${encodeURIComponent(awb)}&language=${encodeURIComponent(lang)}`;
  const prompt = escapeXml(buildPromptText(brand, awb, lang));
  const voiceAttr = twimlVoiceAttr(lang);

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Gather numDigits="1" action="${escapeXml(gatherAction)}" method="POST" timeout="8">
    <Say ${voiceAttr}>${prompt}</Say>
  </Gather>
  <Say ${voiceAttr}>No input received. Our support team will follow up with you shortly. Goodbye.</Say>
</Response>`;

  return c.text(xml, 200, { 'Content-Type': 'text/xml; charset=utf-8' });
}

voiceRoutes.get('/twiml', (c) => handleTwiml(c));
voiceRoutes.post('/twiml', (c) => handleTwiml(c));

voiceRoutes.post('/gather', async (c) => {
  const form = await c.req.formData().catch(() => null);
  const digits = String(form?.get('Digits') ?? '').trim();
  const convId = c.req.query('convId') ?? '';
  const awb = c.req.query('awb') ?? '';
  const rawLang = c.req.query('language') ?? 'en';
  const lang: SupportedLanguage =
    rawLang === 'hi' || rawLang === 'ta' || rawLang === 'hinglish' ? rawLang : 'en';
  const voiceAttr = twimlVoiceAttr(lang);

  if (convId && awb) {
    const db = createDb(c.env.DB);
    const deps = buildOrchestratorDeps(c.env, db);
    const conv = await deps.getConversation(convId);
    if (conv) {
      if (digits === '2') {
        await deps.updateConversation(convId, {
          status: 'handed_off',
          humanTakeover: true,
        });
      }
      await deps.appendTimeline({
        awb: conv.awb,
        ndrId: conv.ndrId,
        conversationId: convId,
        eventType: 'voice_dtmf_received',
        actor: 'twilio',
        summary:
          digits === '1'
            ? 'Customer pressed 1 on voice call (requested re-attempt)'
            : digits === '2'
              ? 'Customer pressed 2 on voice call (requested ops callback)'
              : `Voice call DTMF input received: ${digits || 'none'}`,
        payload: { digits },
      });
    }
  }

  let replyMsg = 'Thank you. Our team will update your shipment shortly. Goodbye.';
  if (digits === '1') {
    replyMsg =
      lang === 'hi'
        ? 'धन्यवाद! हमारी टीम जल्द ही आपकी डिलीवरी का समय शेड्यूल कर देगी। नमस्ते।'
        : 'Thank you! We have noted your request to re-attempt delivery and our ops team will confirm the slot shortly. Goodbye.';
  } else if (digits === '2') {
    replyMsg =
      lang === 'hi'
        ? 'धन्यवाद! हमारे सहायता प्रतिनिधि शीघ्र ही आपसे संपर्क करेंगे। नमस्ते।'
        : 'Thank you! We have escalated your order to our support desk for a callback. Goodbye.';
  }

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say ${voiceAttr}>${escapeXml(replyMsg)}</Say>
</Response>`;

  return c.text(xml, 200, { 'Content-Type': 'text/xml; charset=utf-8' });
});


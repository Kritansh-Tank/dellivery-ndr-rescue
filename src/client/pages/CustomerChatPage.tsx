import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  BellRing,
  CheckCheck,
  Send,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import type { ConversationSummaryDto, MessageDto } from '@shared/types';
import { api } from '../lib/api';

const QUICK_REPLIES = [
  'Tomorrow evening works',
  'Parso subah bhej do',
  'Online UPI link bhej do',
  'Flat 302, Shanti Apartments, near SBI ATM, pincode 560038',
  'STOP',
  'Yes, correct',
];

export function CustomerChatPage({
  conversationId,
  onBack,
}: {
  conversationId: string;
  onBack: () => void;
}) {
  const [conv, setConv] = useState<ConversationSummaryDto | null>(null);
  const [messages, setMessages] = useState<MessageDto[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    const res = await api.getConversation(conversationId);
    setConv(res.conversation);
    setMessages(res.messages);
  }, [conversationId]);

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  const send = async (text: string) => {
    if (!text.trim() || sending) return;
    setSending(true);
    try {
      setDraft('');
      await api.sendMessage(conversationId, text.trim(), 'customer');
      await load();
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="mx-auto max-w-md">
      <div className="mb-3 flex items-center justify-between">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Ops Console
        </button>
        <button
          onClick={async () => {
            await api.triggerReminder(conversationId);
            await load();
          }}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
        >
          <BellRing className="h-3 w-3" />
          Simulate Reminder
        </button>
      </div>

      <div className="flex h-[680px] flex-col overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-lg">
        {/* WhatsApp-style header */}
        <div className="flex items-center gap-3 bg-[#075e54] px-4 py-3 text-white">
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-600">
            <Truck className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-sm font-semibold">
              <span>Dellivery Support</span>
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-300" />
            </div>
            <div className="truncate text-[11px] text-emerald-100">
              {conv ? `${conv.brand} · ${conv.awb} · ${conv.status}` : 'Loading...'}
            </div>
          </div>
        </div>

        {/* Chat thread */}
        <div className="whatsapp-bg flex-1 space-y-2.5 overflow-y-auto px-3 py-4">
          {messages.map((m) => {
            const isCustomer = m.direction === 'inbound';
            return (
              <div key={m.id} className={`flex ${isCustomer ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[85%] rounded-xl px-3 py-2 text-[13px] shadow-xs ${
                    isCustomer ? 'bg-[#d9fdd3] text-slate-900' : 'bg-white text-slate-900'
                  }`}
                >
                  <p className="whitespace-pre-wrap leading-relaxed">{m.text}</p>
                  <div className="mt-1 flex items-center justify-end gap-1 text-[10px] text-slate-500">
                    <span>
                      {new Date(m.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    {isCustomer && <CheckCheck className="h-3 w-3 text-sky-600" />}
                  </div>
                </div>
              </div>
            );
          })}
          {sending && (
            <div className="flex justify-start">
              <div className="rounded-xl bg-white px-3 py-2 text-xs text-slate-500 shadow-xs">
                Typing...
              </div>
            </div>
          )}
        </div>

        {/* Quick test chips */}
        <div className="flex gap-1.5 overflow-x-auto border-t border-slate-200 bg-slate-50 px-2.5 py-2">
          {QUICK_REPLIES.map((q) => (
            <button
              key={q}
              onClick={() => send(q)}
              className="shrink-0 rounded-full border border-emerald-200 bg-white px-2.5 py-1 text-[11px] text-emerald-800 hover:bg-emerald-50"
            >
              {q}
            </button>
          ))}
        </div>

        {/* Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send(draft);
          }}
          className="flex items-center gap-2 bg-[#f0f2f5] px-3 py-2.5"
        >
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Message in EN, Hinglish, हिन्दी, or தமிழ்..."
            className="flex-1 rounded-full border border-slate-200 bg-white px-4 py-2 text-sm outline-none focus:border-emerald-500"
          />
          <button
            type="submit"
            disabled={!draft.trim() || sending}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-[#075e54] text-white hover:bg-[#064e46] disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}


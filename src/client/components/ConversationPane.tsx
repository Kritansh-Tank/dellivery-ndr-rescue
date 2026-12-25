import React, { useState } from 'react';
import {
  BellRing,
  Bot,
  CheckCheck,
  ExternalLink,
  Headphones,
  PhoneCall,
  Send,
  ShieldCheck,
  User,
} from 'lucide-react';
import type { ConversationSummaryDto, MessageDto } from '@shared/types';
import { LanguageBadge, StatusBadge } from './StatusBadge';

export function ConversationPane({
  conversation,
  messages,
  onSendOpsReply,
  onSendCustomerReply,
  onToggleTakeover,
  onTriggerReminder,
  onTriggerVoice,
  onOpenChat,
}: {
  conversation: ConversationSummaryDto;
  messages: MessageDto[];
  onSendOpsReply: (text: string) => Promise<void>;
  onSendCustomerReply: (text: string) => Promise<void>;
  onToggleTakeover: (active: boolean) => Promise<void>;
  onTriggerReminder: () => Promise<void>;
  onTriggerVoice: () => Promise<void>;
  onOpenChat: (id: string) => void;
}) {
  const [draft, setDraft] = useState('');
  const [sendAs, setSendAs] = useState<'human_ops' | 'customer'>(
    conversation.humanTakeover ? 'human_ops' : 'customer'
  );
  const [busy, setBusy] = useState(false);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || busy) return;
    setBusy(true);
    try {
      const txt = draft.trim();
      setDraft('');
      if (sendAs === 'human_ops') {
        await onSendOpsReply(txt);
      } else {
        await onSendCustomerReply(txt);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-white">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="truncate text-sm font-semibold text-slate-900">
              {conversation.customerName}
            </span>
            <span className="font-mono text-xs text-slate-500">{conversation.awb}</span>
            <LanguageBadge lang={conversation.language} />
            <StatusBadge status={conversation.status} />
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500">
            <span className="font-medium text-slate-700">{conversation.brand}</span>
            <span>·</span>
            <span>{conversation.reasonCode}</span>
            <span>·</span>
            <span>₹{conversation.codAmount} COD</span>
            <span>·</span>
            <span>{conversation.city} ({conversation.pincode})</span>
            <span>·</span>
            <span className="inline-flex items-center gap-0.5 text-emerald-700">
              <ShieldCheck className="h-3 w-3" />
              {conversation.maskedPhone}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => onToggleTakeover(!conversation.humanTakeover)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
              conversation.humanTakeover
                ? 'border-indigo-300 bg-indigo-600 text-white hover:bg-indigo-700'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Headphones className="h-3.5 w-3.5" />
            {conversation.humanTakeover ? 'Release to AI' : 'Take Over'}
          </button>
          <button
            onClick={onTriggerReminder}
            disabled={conversation.status === 'opted_out' || conversation.status === 'resolved'}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            title="Send 1 reminder, then hand off on second trigger"
          >
            <BellRing className="h-3.5 w-3.5" />
            {conversation.reminderSentAt ? 'Hand Off' : 'Reminder'}
          </button>
          <button
            onClick={onTriggerVoice}
            disabled={conversation.status === 'opted_out'}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            title="Bonus: Trigger outbound voice fallback"
          >
            <PhoneCall className="h-3.5 w-3.5" />
            Voice
          </button>
          <button
            onClick={() => onOpenChat(conversation.id)}
            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Customer View
          </button>
        </div>
      </div>

      {/* Messages */}
      <div className="whatsapp-bg flex-1 space-y-2.5 overflow-y-auto px-4 py-4">
        {messages.map((m) => {
          const isOutbound = m.direction === 'outbound';
          return (
            <div key={m.id} className={`flex ${isOutbound ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[82%] rounded-xl px-3.5 py-2 shadow-xs ${
                  isOutbound
                    ? m.sender === 'human_ops'
                      ? 'bg-indigo-100 text-indigo-950'
                      : 'bg-[#d9fdd3] text-slate-900'
                    : 'bg-white text-slate-900'
                }`}
              >
                <div className="mb-0.5 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  {m.sender === 'customer' && <User className="h-3 w-3" />}
                  {m.sender === 'agent' && <Bot className="h-3 w-3 text-emerald-700" />}
                  {m.sender === 'human_ops' && <Headphones className="h-3 w-3 text-indigo-700" />}
                  <span>
                    {m.sender === 'human_ops' ? 'Human Ops' : m.sender === 'agent' ? 'AI Agent' : 'Customer'}
                  </span>
                </div>
                <p className="whitespace-pre-wrap text-[13px] leading-relaxed">{m.text}</p>
                <div className="mt-1 flex items-center justify-end gap-1 text-[10px] text-slate-500">
                  <span>{new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                  {isOutbound && <CheckCheck className="h-3 w-3 text-sky-600" />}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Composer */}
      <form onSubmit={handleSend} className="border-t border-slate-200 bg-slate-50 px-3 py-2.5">
        <div className="mb-2 flex items-center gap-2 text-[11px]">
          <span className="text-slate-500">Send as:</span>
          <button
            type="button"
            onClick={() => setSendAs('human_ops')}
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium ${
              sendAs === 'human_ops' ? 'bg-indigo-600 text-white' : 'bg-white text-slate-600 border border-slate-200'
            }`}
          >
            <Headphones className="h-3 w-3" /> Human Ops
          </button>
          <button
            type="button"
            onClick={() => setSendAs('customer')}
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium ${
              sendAs === 'customer' ? 'bg-emerald-600 text-white' : 'bg-white text-slate-600 border border-slate-200'
            }`}
          >
            <User className="h-3 w-3" /> Simulate Customer
          </button>
        </div>
        <div className="flex gap-2">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={
              sendAs === 'human_ops'
                ? 'Type manual ops reply (auto-enables human takeover)...'
                : 'Simulate customer message in EN, Hinglish, HI, or TA...'
            }
            className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-500"
          />
          <button
            type="submit"
            disabled={!draft.trim() || busy}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
            Send
          </button>
        </div>
      </form>
    </div>
  );
}


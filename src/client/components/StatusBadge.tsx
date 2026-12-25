import React from 'react';
import {
  Ban,
  Bot,
  CheckCircle2,
  Clock,
  Headphones,
  MessageSquareWarning,
  ShieldAlert,
} from 'lucide-react';

const STATUS_STYLES: Record<string, { label: string; cls: string; Icon: React.ElementType }> = {
  resolved: { label: 'Resolved', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', Icon: CheckCircle2 },
  awaiting_customer: { label: 'Awaiting Reply', cls: 'bg-amber-50 text-amber-700 border-amber-200', Icon: Clock },
  awaiting_confirm: { label: 'Confirming', cls: 'bg-sky-50 text-sky-700 border-sky-200', Icon: Bot },
  handed_off: { label: 'Handed Off', cls: 'bg-orange-50 text-orange-700 border-orange-200', Icon: MessageSquareWarning },
  opted_out: { label: 'Opted Out', cls: 'bg-rose-50 text-rose-700 border-rose-200', Icon: Ban },
  closed_abusive: { label: 'Closed (Abuse)', cls: 'bg-slate-100 text-slate-700 border-slate-300', Icon: ShieldAlert },
  human_takeover: { label: 'Human Takeover', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200', Icon: Headphones },
};

export function StatusBadge({ status }: { status: string }) {
  const cfg = STATUS_STYLES[status] ?? {
    label: status,
    cls: 'bg-slate-100 text-slate-700 border-slate-200',
    Icon: Clock,
  };
  const Icon = cfg.Icon;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${cfg.cls}`}>
      <Icon className="h-3 w-3" />
      {cfg.label}
    </span>
  );
}

export function LanguageBadge({ lang }: { lang: string }) {
  const labels: Record<string, string> = {
    en: 'EN',
    hinglish: 'Hinglish',
    hi: 'हिन्दी',
    ta: 'தமிழ்',
  };
  return (
    <span className="inline-flex items-center rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
      {labels[lang] ?? lang}
    </span>
  );
}


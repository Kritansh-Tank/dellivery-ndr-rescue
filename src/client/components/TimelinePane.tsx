import React from 'react';
import {
  Activity,
  Ban,
  Bot,
  CheckCircle2,
  Headphones,
  MapPinCheck,
  MessageSquare,
  PhoneCall,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import type { TimelineEventDto, VoiceCallDto } from '@shared/types';

function eventIcon(eventType: string) {
  switch (eventType) {
    case 'tms_write_succeeded':
      return { Icon: CheckCircle2, cls: 'bg-emerald-50 text-emerald-600' };
    case 'tms_write_failed':
      return { Icon: XCircle, cls: 'bg-rose-50 text-rose-600' };
    case 'tms_write_started':
      return { Icon: RefreshCw, cls: 'bg-sky-50 text-sky-600' };
    case 'pincode_checked':
      return { Icon: MapPinCheck, cls: 'bg-teal-50 text-teal-600' };
    case 'opt_out_triggered':
      return { Icon: Ban, cls: 'bg-rose-50 text-rose-600' };
    case 'policy_guard_triggered':
    case 'closed_abusive':
      return { Icon: ShieldAlert, cls: 'bg-amber-50 text-amber-600' };
    case 'human_takeover_started':
    case 'human_takeover_released':
    case 'human_message_sent':
      return { Icon: Headphones, cls: 'bg-indigo-50 text-indigo-600' };
    case 'voice_call_triggered':
      return { Icon: PhoneCall, cls: 'bg-purple-50 text-purple-600' };
    case 'conversation_started':
    case 'reminder_sent':
      return { Icon: Bot, cls: 'bg-sky-50 text-sky-600' };
    case 'message_inbound':
    case 'message_outbound':
      return { Icon: MessageSquare, cls: 'bg-slate-100 text-slate-600' };
    default:
      return { Icon: Activity, cls: 'bg-slate-100 text-slate-600' };
  }
}

export function TimelinePane({
  timeline,
  voiceCalls,
}: {
  timeline: TimelineEventDto[];
  voiceCalls: VoiceCallDto[];
}) {
  return (
    <div className="flex h-full flex-col overflow-hidden bg-white">
      <div className="border-b border-slate-200 px-4 py-3">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-slate-500" />
          <h3 className="text-sm font-semibold text-slate-900">Shipment Timeline</h3>
          <span className="ml-auto rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
            {timeline.length} events
          </span>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-3">
        {voiceCalls.length > 0 && (
          <div className="mb-4 rounded-lg border border-purple-200 bg-purple-50/60 p-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-purple-800">
              <PhoneCall className="h-3.5 w-3.5" />
              Outbound Voice Fallback ({voiceCalls[0].provider})
            </div>
            <pre className="mt-1.5 whitespace-pre-wrap font-sans text-[11px] leading-relaxed text-purple-900">
              {voiceCalls[0].transcript}
            </pre>
          </div>
        )}

        {timeline.length === 0 ? (
          <p className="text-xs text-slate-500">No timeline events yet.</p>
        ) : (
          <ol className="space-y-3">
            {timeline.map((ev) => {
              const { Icon, cls } = eventIcon(ev.eventType);
              return (
                <li key={ev.id} className="relative flex gap-2.5">
                  <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${cls}`}>
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium text-slate-800">{ev.summary}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[10px] text-slate-500">
                      <span>{ev.actor}</span>
                      <span>·</span>
                      <span>{new Date(ev.createdAt).toLocaleTimeString()}</span>
                    </div>
                    {ev.payload && Object.keys(ev.payload).length > 0 && (
                      <div className="mt-1 rounded bg-slate-50 px-2 py-1 font-mono text-[10px] text-slate-600 break-all">
                        {JSON.stringify(ev.payload)}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </div>
  );
}


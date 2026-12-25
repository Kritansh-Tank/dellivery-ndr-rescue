import React, { useCallback, useEffect, useState } from 'react';
import {
  Filter,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
} from 'lucide-react';
import {
  ALL_BRANDS,
  type ConversationSummaryDto,
  type MessageDto,
  type MetricsDto,
  type TimelineEventDto,
  type VoiceCallDto,
} from '@shared/types';
import { api } from '../lib/api';
import { ConversationPane } from '../components/ConversationPane';
import { MetricsBar } from '../components/MetricsBar';
import { LanguageBadge, StatusBadge } from '../components/StatusBadge';
import { TimelinePane } from '../components/TimelinePane';

export function OpsConsolePage({ onOpenChat }: { onOpenChat: (id: string) => void }) {
  const [metrics, setMetrics] = useState<MetricsDto | null>(null);
  const [items, setItems] = useState<ConversationSummaryDto[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<{
    conversation: ConversationSummaryDto;
    messages: MessageDto[];
    timeline: TimelineEventDto[];
    voiceCalls: VoiceCallDto[];
  } | null>(null);

  const [filters, setFilters] = useState({
    status: 'all',
    reason: 'all',
    brand: 'all',
    language: 'all',
    q: '',
  });
  const [toast, setToast] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  const loadListAndMetrics = useCallback(async () => {
    const [m, list] = await Promise.all([api.metrics(), api.listConversations(filters)]);
    setMetrics(m);
    setItems(list.items);
    if (!selectedId && list.items.length > 0) {
      setSelectedId(list.items[0].id);
    }
  }, [filters, selectedId]);

  const loadDetail = useCallback(async (id: string) => {
    const data = await api.getConversation(id);
    setDetail(data);
  }, []);

  useEffect(() => {
    loadListAndMetrics().catch((err) => showToast(err.message));
  }, [loadListAndMetrics]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    loadDetail(selectedId).catch((err) => showToast(err.message));
  }, [selectedId, loadDetail]);

  const handleSync = async () => {
    setSyncing(true);
    try {
      const res = await api.syncNdrs(1, 15);
      showToast(`Synced ${res.created} new NDRs (${res.skipped} already ingested)`);
      await loadListAndMetrics();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setSyncing(false);
    }
  };

  const handleCreateSandbox = async () => {
    setSyncing(true);
    try {
      const res = await api.createSandboxNdr({
        reason_code: 'ADDRESS_ISSUE',
        language: 'en',
        customer_name: 'Priya Nair',
      });
      showToast(`Created test NDR ${res.awb}`);
      setSelectedId(res.conversation_id);
      await loadListAndMetrics();
      await loadDetail(res.conversation_id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create sandbox NDR');
    } finally {
      setSyncing(false);
    }
  };

  const refreshSelected = async () => {
    await loadListAndMetrics();
    if (selectedId) await loadDetail(selectedId);
  };

  return (
    <div className="space-y-4">
      {/* Actions bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">NDR Rescue Ops Console</h1>
          <p className="text-xs text-slate-500">
            Live multilingual queue, human takeover, idempotent TMS write-backs & cost tracking
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleCreateSandbox}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            New Sandbox NDR
          </button>
          <button
            onClick={handleSync}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
            Poll TMS Open NDRs
          </button>
        </div>
      </div>

      {toast && (
        <div className="rounded-lg border border-slate-200 bg-slate-900 px-3 py-2 text-xs text-white shadow-sm">
          {toast}
        </div>
      )}

      <MetricsBar metrics={metrics} />

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-3">
        <Filter className="h-4 w-4 text-slate-400" />
        <div className="relative flex-1 min-w-[180px]">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
          <input
            value={filters.q}
            onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value }))}
            placeholder="Search AWB, customer, brand, pincode..."
            className="w-full rounded-lg border border-slate-200 pl-8 pr-3 py-1.5 text-xs outline-none focus:border-emerald-500"
          />
        </div>
        <select
          value={filters.status}
          onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}
          className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
        >
          <option value="all">All Statuses</option>
          <option value="awaiting_customer">Awaiting Reply</option>
          <option value="awaiting_confirm">Confirming</option>
          <option value="resolved">Resolved</option>
          <option value="handed_off">Handed Off</option>
          <option value="human_takeover">Human Takeover</option>
          <option value="opted_out">Opted Out</option>
          <option value="closed_abusive">Closed (Abuse)</option>
        </select>
        <select
          value={filters.reason}
          onChange={(e) => setFilters((f) => ({ ...f, reason: e.target.value }))}
          className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
        >
          <option value="all">All Reasons</option>
          <option value="CUSTOMER_NOT_REACHABLE">Not Reachable</option>
          <option value="ADDRESS_ISSUE">Address Issue</option>
          <option value="FUTURE_DELIVERY_REQUESTED">Future Delivery</option>
          <option value="COD_NOT_READY">COD Not Ready</option>
          <option value="CUSTOMER_REFUSED">Refused / Not Ordered</option>
        </select>
        <select
          value={filters.brand}
          onChange={(e) => setFilters((f) => ({ ...f, brand: e.target.value }))}
          className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
        >
          <option value="all">All Brands</option>
          {ALL_BRANDS.map((b) => (
            <option key={b} value={b}>{b}</option>
          ))}
        </select>
        <select
          value={filters.language}
          onChange={(e) => setFilters((f) => ({ ...f, language: e.target.value }))}
          className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
        >
          <option value="all">All Languages</option>
          <option value="en">English</option>
          <option value="hinglish">Hinglish</option>
          <option value="hi">Hindi (हिन्दी)</option>
          <option value="ta">Tamil (தமிழ்)</option>
        </select>
      </div>

      {/* Split Workspace */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12" style={{ minHeight: '560px' }}>
        {/* Queue */}
        <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white lg:col-span-3">
          <div className="border-b border-slate-200 px-3 py-2.5 text-xs font-semibold text-slate-700">
            Active Queue ({items.length})
          </div>
          <div className="flex-1 divide-y divide-slate-100 overflow-y-auto max-h-[560px]">
            {items.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                <Sparkles className="mx-auto mb-2 h-6 w-6 text-slate-300" />
                No NDR conversations yet. Click <strong>Poll TMS Open NDRs</strong> or{' '}
                <strong>New Sandbox NDR</strong> to start.
              </div>
            ) : (
              items.map((item) => (
                <button
                  key={item.id}
                  onClick={() => setSelectedId(item.id)}
                  className={`w-full px-3 py-2.5 text-left transition hover:bg-slate-50 ${
                    selectedId === item.id ? 'bg-emerald-50/70 border-l-2 border-emerald-600' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-slate-900">
                      {item.customerName}
                    </span>
                    <LanguageBadge lang={item.language} />
                  </div>
                  <div className="mt-0.5 flex items-center justify-between text-[11px] text-slate-500">
                    <span className="font-mono">{item.awb}</span>
                    <span>{item.brand}</span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-1">
                    <StatusBadge status={item.status} />
                    <span className="text-[10px] text-slate-400">
                      ₹{item.estimatedCostInr.toFixed(2)}
                    </span>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Conversation Pane */}
        <div className="overflow-hidden rounded-xl border border-slate-200 lg:col-span-6 h-[600px]">
          {detail ? (
            <ConversationPane
              key={detail.conversation.id}
              conversation={detail.conversation}
              messages={detail.messages}
              onSendOpsReply={async (text) => {
                await api.sendMessage(detail.conversation.id, text, 'human_ops');
                await refreshSelected();
              }}
              onSendCustomerReply={async (text) => {
                await api.sendMessage(detail.conversation.id, text, 'customer');
                await refreshSelected();
              }}
              onToggleTakeover={async (active) => {
                await api.setTakeover(detail.conversation.id, active);
                await refreshSelected();
              }}
              onTriggerReminder={async () => {
                const res = await api.triggerReminder(detail.conversation.id);
                showToast(`Follow-up: ${res.action}`);
                await refreshSelected();
              }}
              onTriggerVoice={async () => {
                const res = await api.triggerVoice(detail.conversation.id);
                showToast(`Voice call (${res.call.provider}): ${res.call.status}`);
                await refreshSelected();
              }}
              onOpenChat={onOpenChat}
            />
          ) : (
            <div className="flex h-full items-center justify-center bg-white text-sm text-slate-400">
              Select a conversation from the queue
            </div>
          )}
        </div>

        {/* Timeline */}
        <div className="overflow-hidden rounded-xl border border-slate-200 lg:col-span-3 h-[600px]">
          {detail ? (
            <TimelinePane timeline={detail.timeline} voiceCalls={detail.voiceCalls} />
          ) : (
            <div className="flex h-full items-center justify-center bg-white text-xs text-slate-400">
              Shipment audit timeline appears here
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

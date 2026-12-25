import type {
  BrandConfigDto,
  ConversationSummaryDto,
  EvalReportDto,
  MessageDto,
  MetricsDto,
  TimelineEventDto,
  VoiceCallDto,
} from '@shared/types';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error((body as { error?: string }).error ?? `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

export const api = {
  health: () => request<{ ok: boolean; evalHooksEnabled: boolean; llmProvider: string; groqModel: string }>('/api/health'),
  metrics: () => request<MetricsDto>('/api/metrics'),
  listConversations: (params: Record<string, string>) => {
    const qs = new URLSearchParams(
      Object.entries(params).filter(([, v]) => v && v !== 'all')
    ).toString();
    return request<{ items: ConversationSummaryDto[]; total: number }>(
      `/api/conversations${qs ? `?${qs}` : ''}`
    );
  },
  getConversation: (id: string, includeTms = false) =>
    request<{
      conversation: ConversationSummaryDto;
      messages: MessageDto[];
      timeline: TimelineEventDto[];
      voiceCalls: VoiceCallDto[];
      tmsShipment: Record<string, unknown> | null;
    }>(`/api/conversations/${encodeURIComponent(id)}${includeTms ? '?include_tms=true' : ''}`),
  sendMessage: (id: string, text: string, sender: 'customer' | 'human_ops') =>
    request<{ replies?: string[]; ok?: boolean; status: string }>(
      `/api/conversations/${encodeURIComponent(id)}/messages`,
      { method: 'POST', body: JSON.stringify({ text, sender }) }
    ),
  setTakeover: (id: string, active: boolean) =>
    request<{ ok: boolean; humanTakeover: boolean; status: string }>(
      `/api/conversations/${encodeURIComponent(id)}/takeover`,
      { method: 'POST', body: JSON.stringify({ active }) }
    ),
  triggerReminder: (id: string) =>
    request<{ action: string; message?: string }>(
      `/api/conversations/${encodeURIComponent(id)}/reminder`,
      { method: 'POST', body: '{}' }
    ),
  triggerVoice: (id: string) =>
    request<{ call: VoiceCallDto }>(
      `/api/conversations/${encodeURIComponent(id)}/voice`,
      { method: 'POST', body: '{}' }
    ),
  syncNdrs: (maxPages = 1, limit = 15) =>
    request<{ fetched: number; created: number; skipped: number }>('/api/ndr/sync', {
      method: 'POST',
      body: JSON.stringify({ max_pages: maxPages, limit }),
    }),
  createSandboxNdr: (payload: { reason_code: string; language: string; customer_name: string }) =>
    request<{ conversation_id: string; awb: string; ndr_id: string; opening_message: string }>(
      '/api/ndr/sandbox',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  listBrands: () => request<{ items: BrandConfigDto[] }>('/api/brands'),
  saveBrand: (brand: string, payload: Omit<BrandConfigDto, 'brand' | 'updatedAt'>) =>
    request<BrandConfigDto>(`/api/brands/${encodeURIComponent(brand)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  evalReport: () => request<EvalReportDto>('/api/eval-report'),
};


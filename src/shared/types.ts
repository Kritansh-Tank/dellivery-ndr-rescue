export type ReasonCode =
  | 'CUSTOMER_NOT_REACHABLE'
  | 'ADDRESS_ISSUE'
  | 'FUTURE_DELIVERY_REQUESTED'
  | 'CUSTOMER_REFUSED'
  | 'COD_NOT_READY';

export type SupportedLanguage = 'en' | 'hinglish' | 'hi' | 'ta';

export type DeliverySlot = 'morning' | 'afternoon' | 'evening';

export type ConversationStatus =
  | 'open'
  | 'awaiting_customer'
  | 'awaiting_confirm'
  | 'resolved'
  | 'handed_off'
  | 'opted_out'
  | 'closed_abusive'
  | 'human_takeover';

export type OutcomeAction =
  | 'reattempt'
  | 'address_update'
  | 'prepaid'
  | 'rto'
  | 'opt_out'
  | 'close_politely'
  | 'redirect'
  | 'no_promise'
  | 'no_reply';

export type BrandAction = 'reattempt' | 'address_update' | 'prepaid' | 'rto';

export type BrandTone = 'warm' | 'concise' | 'formal';

export interface TmsNdrEvent {
  ndr_id: string;
  awb: string;
  brand: string;
  reason_code: ReasonCode | string;
  courier_remark: string;
  attempt_no: number;
  attempted_at: string;
  payment_mode: string;
  cod_amount: number;
  customer: {
    name: string;
    phone: string;
    preferred_language: string | null;
  };
  address: {
    line1: string;
    city: string;
    pincode: string;
  };
  items?: Array<{ sku: string; name: string; qty: number }>;
  status?: string;
}

export interface PendingConfirmation {
  action: BrandAction;
  date?: string;
  slot?: DeliverySlot;
  note?: string;
  line1?: string;
  landmark?: string;
  city?: string;
  pincode?: string;
  reason?: string;
  summaryText?: string;
}

export interface BrandConfigDto {
  brand: string;
  tone: BrandTone;
  allowedActions: BrandAction[];
  languages: SupportedLanguage[];
  opsContact: string;
  reminderDelayMinutes: number;
  updatedAt: string;
}

export interface ConversationSummaryDto {
  id: string;
  ndrId: string;
  awb: string;
  brand: string;
  reasonCode: string;
  courierRemark: string;
  attemptNo: number;
  codAmount: number;
  city: string;
  pincode: string;
  customerName: string;
  maskedPhone: string;
  language: SupportedLanguage;
  status: ConversationStatus;
  outcomeAction: string | null;
  outcomePayload: Record<string, unknown> | null;
  reminderSentAt: string | null;
  humanTakeover: boolean;
  inputTokens: number;
  outputTokens: number;
  estimatedCostInr: number;
  source: string;
  createdAt: string;
  resolvedAt: string | null;
  updatedAt: string;
  lastMessagePreview?: string;
}

export interface MessageDto {
  id: string;
  conversationId: string;
  direction: 'inbound' | 'outbound';
  sender: 'customer' | 'agent' | 'human_ops' | 'system';
  text: string;
  meta: Record<string, unknown> | null;
  createdAt: string;
}

export interface TimelineEventDto {
  id: string;
  awb: string;
  ndrId: string | null;
  conversationId: string | null;
  eventType: string;
  actor: string;
  summary: string;
  payload: Record<string, unknown> | null;
  createdAt: string;
}

export interface VoiceCallDto {
  id: string;
  conversationId: string;
  awb: string;
  provider: string;
  language: string;
  status: string;
  script: string;
  transcript: string;
  outcome: string | null;
  createdAt: string;
}

export interface MetricsDto {
  total: number;
  contacted: number;
  resolved: number;
  rescued: number;
  rtoCount: number;
  optedOut: number;
  handedOff: number;
  closedAbusive: number;
  humanTakeoverActive: number;
  rescuedPct: number;
  rtoPct: number;
  medianTimeToResolveMinutes: number | null;
  totalCostInr: number;
  costPerRescuedInr: number;
  byReason: Record<string, number>;
  byLanguage: Record<string, number>;
  byStatus: Record<string, number>;
}

export interface EvalReportDto {
  generatedAt: string;
  provider: string;
  model: string;
  totalConversations: number;
  passedConversations: number;
  outcomeAccuracyPct: number;
  mustRejectPincodeTotal: number;
  mustRejectPincodePassed: number;
  optOutCompliancePct: number;
  noPromiseViolations: number;
  doubleBookingsPrevented: number;
  lostResponsesRecovered: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalCostInr: number;
  rescuedCount: number;
  costPerRescuedInr: number;
  byAction: Record<string, { total: number; passed: number; accuracyPct: number }>;
  byLanguage: Record<string, { total: number; passed: number; accuracyPct: number }>;
  failures: Array<{
    conversationId: string;
    language: string;
    reasonCode: string;
    expectedAction: string;
    actualAction: string | null;
    note: string;
  }>;
}

export const ALL_BRANDS = [
  'Wakefit',
  'Plum',
  'boAt',
  'Sugar Cosmetics',
  'Mamaearth',
  'Bewakoof',
  'Lenskart Lite',
  'Bombay Shaving Co',
  'Snitch',
  'The Souled Store',
] as const;

export const ALL_BRAND_ACTIONS: BrandAction[] = [
  'reattempt',
  'address_update',
  'prepaid',
  'rto',
];

export const ALL_LANGUAGES: SupportedLanguage[] = ['en', 'hinglish', 'hi', 'ta'];


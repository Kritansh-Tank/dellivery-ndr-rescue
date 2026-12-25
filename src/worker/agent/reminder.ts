import { buildReminderMessage } from './prompts';
import type { OrchestratorDeps } from './orchestrator';

export interface ReminderOutcome {
  action: 'sent_reminder' | 'handed_off' | 'skipped';
  message?: string;
}

// Enforces Ritu's rule: EXACTLY ONE reminder on no-reply, then hand off to ops.
export async function processNoReplyFollowUp(
  conversationId: string,
  deps: OrchestratorDeps
): Promise<ReminderOutcome> {
  const conv = await deps.getConversation(conversationId);
  if (!conv) return { action: 'skipped' };

  if (
    conv.status === 'opted_out' ||
    conv.status === 'resolved' ||
    conv.status === 'closed_abusive' ||
    conv.status === 'handed_off' ||
    conv.humanTakeover
  ) {
    return { action: 'skipped' };
  }

  const nowIso = new Date(deps.nowMsFn?.() ?? Date.now()).toISOString();

  if (!conv.reminderSentAt) {
    const reminderText = buildReminderMessage(conv.awb, conv.brand, conv.language);
    await deps.appendMessage({
      id: crypto.randomUUID(),
      conversationId: conv.id,
      direction: 'outbound',
      sender: 'agent',
      text: reminderText,
      meta: { kind: 'reminder', reminderNumber: 1 },
      createdAt: nowIso,
    });
    await deps.updateConversation(conv.id, {
      reminderSentAt: nowIso,
      updatedAt: nowIso,
    });
    await deps.appendTimeline({
      awb: conv.awb,
      ndrId: conv.ndrId,
      conversationId: conv.id,
      eventType: 'reminder_sent',
      actor: 'agent',
      summary: 'Sent single follow-up reminder (no reply yet)',
      payload: { language: conv.language },
    });
    return { action: 'sent_reminder', message: reminderText };
  }

  // Already sent 1 reminder -> NEVER send a second one; hand off to ops.
  await deps.updateConversation(conv.id, {
    status: 'handed_off',
    outcomeAction: conv.outcomeAction ?? 'no_reply',
    updatedAt: nowIso,
  });
  await deps.appendTimeline({
    awb: conv.awb,
    ndrId: conv.ndrId,
    conversationId: conv.id,
    eventType: 'handed_off_no_reply',
    actor: 'agent',
    summary: 'No reply after 1 reminder; handed off to NDR ops desk',
    payload: { reminder_sent_at: conv.reminderSentAt },
  });
  return { action: 'handed_off' };
}


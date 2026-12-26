import { pushMessage } from './push-event.ts';

type Event = { id: string; club_id: string; call_up_id: string | null; event_key: string; kind?: 'published' | 'pending' | 'reminder' | 'vote' | 'cancelled' | 'evaluation' | 'evaluation_deadline' | 'club_approved' | 'club_join_request' | 'lineup_review' | 'lineup_suggestion' | 'lineup_selected' | 'lineup_not_selected' | 'lineup_instruction' | 'trial_reminder' | 'lineup_missing'; scheduled_start?: string | null; club_name_snapshot?: string | null; actor_ea_id?: string | null; vote_availability?: string | null; lineup_draft_id?: string | null; lineup_draft_title?: string | null };
type Delivery = { id: string; token_snapshot: string; user_id?: string | null; can_vote?: boolean; preferred_language?: string | null };
type State = 'sent' | 'failed' | 'unknown';
export type ReminderStore = {
  prepare: () => Promise<void>;
  events: () => Promise<Event[]>;
  claim: (id: string) => Promise<Delivery[]>;
  finish: (id: string, state: State, ticketId: string | null) => Promise<void>;
};

export async function dispatchReminders(store: ReminderStore, submit: (messages: ReturnType<typeof pushMessage>[]) => Promise<unknown>) {
  await store.prepare();
  const counts = { attempted: 0, accepted: 0, failed: 0, unknown: 0 };
  for (const event of await store.events()) {
    const deliveries = await store.claim(event.id);
    if (!deliveries.length) continue;
    counts.attempted += deliveries.length;
    let tickets: unknown[] = [];
    try {
      const response = await submit(deliveries.map(delivery => pushMessage({ clubId: event.club_id, callUpId: event.call_up_id, eventKey: event.event_key, kind: event.kind ?? 'reminder', scheduledStart: event.scheduled_start ?? null, actorEaId: event.actor_ea_id ?? null, availability: event.vote_availability ?? null, clubName: event.club_name_snapshot ?? null, lineupDraftId: event.lineup_draft_id ?? null, lineupDraftTitle: event.lineup_draft_title ?? null }, delivery.token_snapshot, delivery.user_id, delivery.can_vote ?? true, delivery.preferred_language ?? 'es')));
      if (response && typeof response === 'object' && 'data' in response && Array.isArray(response.data) && response.data.length === deliveries.length) tickets = response.data;
    } catch { /* Una respuesta ambigua nunca se reenvía automáticamente. */ }
    for (const [index, delivery] of deliveries.entries()) {
      const ticket = tickets[index];
      let state: State = 'unknown'; let ticketId: string | null = null;
      if (ticket && typeof ticket === 'object' && 'status' in ticket) {
        if (ticket.status === 'ok' && 'id' in ticket && typeof ticket.id === 'string' && ticket.id.length > 0 && ticket.id.length <= 200) { state = 'sent'; ticketId = ticket.id; }
        else if (ticket.status === 'error') state = 'failed';
      }
      await store.finish(delivery.id, state, ticketId);
      if (state === 'sent') counts.accepted++;
      else counts[state]++;
    }
  }
  return counts;
}

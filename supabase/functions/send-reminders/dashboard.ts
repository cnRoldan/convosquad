// Generado con node scripts/export-reminder-dashboard.mjs. Edita los archivos originales.
import { createHash, timingSafeEqual } from 'node:crypto';
import { createClient } from 'npm:@supabase/supabase-js@2.117.3';

const copy = {
 es: { lineup_instruction:'Tienes indicaciones para esta convocatoria', instructionBody:'Tu capitán te ha dejado indicaciones. Abre «Mis indicaciones» para consultarlas.', evaluation_deadline:"Últimas horas para valorar", evaluationDeadlineBody:"¡Valora a tus jugadores en su última convocatoria antes de que expire el tiempo!", club_join_request:"Nueva solicitud de acceso", joinRequestBody:"quiere unirse a", reviewRequests:"Revisa las solicitudes pendientes.", club_approved:"Solicitud aceptada", admissionBody:"te ha admitido en su club. Ya puedes acceder a sus convocatorias.", evaluation:'Hora de valorar a los jugadores', evaluationBody:'Ya puedes valorar el desempeño de los jugadores de esta convocatoria. Abre ConvoSquad para puntuar.', cancelled:'Convocatoria cancelada', vote:'Nueva respuesta en tu convocatoria', published:'Nueva convocatoria', reminder:'Último aviso para votar', pending:'Confirma tu disponibilidad', lineup_review:'🗳️ Nueva alineación para valorar', lineup_suggestion:'💡 Cambio sugerido en una alineación', lineup_selected:'🎉 ¡Enhorabuena, estás en el 11!', lineup_not_selected:'⚽ Alineación publicada', cancelledBody:'Tu club ha cancelado esta convocatoria. Ya no se puede votar.', publishedBody:'Mantén pulsado el aviso para elegir Disponible, No disponible o Backup.', readOnly:'Tu club tiene una convocatoria. Abre ConvoSquad para consultarla.', reminderBody:'Aún no has respondido. Mantén pulsado el aviso para elegir Disponible, No disponible o Backup.', pendingBody:'Hay una convocatoria pendiente. Mantén pulsado el aviso para elegir tu respuesta.', available:'Disponible', unavailable:'No disponible', backup:'Backup', player:'Un jugador', voted:'ha votado' },
 en: { lineup_instruction:'You have instructions for this call-up', instructionBody:'Your captain has left you instructions. Open “My instructions” to read them.', evaluation_deadline:"Last hours to rate your players", evaluationDeadlineBody:"Rate your players in their latest call-up before time runs out!", club_join_request:"New join request", joinRequestBody:"wants to join", reviewRequests:"Review the pending requests.", club_approved:"Request accepted", admissionBody:"has accepted you into the club. You can now access its call-ups.", evaluation:'Time to rate the players', evaluationBody:'You can now rate the players in this call-up. Open ConvoSquad to give your ratings.', cancelled:'Call-up cancelled', vote:'New response to your call-up', published:'New call-up', reminder:'Last reminder to vote', pending:'Confirm your availability', lineup_review:'🗳️ Lineup ready for review', lineup_suggestion:'💡 A lineup has a suggested change', lineup_selected:'🎉 You are in the starting 11!', lineup_not_selected:'⚽ Lineup published', cancelledBody:'Your club has cancelled this call-up. Voting is closed.', publishedBody:'Press and hold this notification to choose Available, Unavailable or Backup.', readOnly:'Your club has a call-up. Open ConvoSquad to view it.', reminderBody:'You have not responded yet. Press and hold this notification to choose Available, Unavailable or Backup.', pendingBody:'A call-up is awaiting your response. Press and hold this notification to choose your response.', available:'Available', unavailable:'Unavailable', backup:'Backup', player:'A player', voted:'voted' },
 de: { lineup_instruction:'Anweisungen für diesen Spieltagskader', instructionBody:'Dein Kapitän hat dir Anweisungen hinterlassen. Öffne „Meine Anweisungen“, um sie zu lesen.', evaluation_deadline:"Letzte Stunden für die Bewertung", evaluationDeadlineBody:"Bewerte deine Spieler im letzten Aufgebot, bevor die Zeit abläuft!", club_join_request:"Neue Beitrittsanfrage", joinRequestBody:"möchte folgendem Verein beitreten:", reviewRequests:"Prüfe die ausstehenden Anfragen.", club_approved:"Anfrage angenommen", admissionBody:"hat dich in den Verein aufgenommen. Du kannst jetzt auf die Aufgebote zugreifen.", evaluation:'Zeit für die Spielerbewertung', evaluationBody:'Du kannst jetzt die Spieler dieses Aufgebots bewerten. Öffne ConvoSquad, um Bewertungen abzugeben.', cancelled:'Aufgebot abgesagt', vote:'Neue Antwort auf dein Aufgebot', published:'Neues Aufgebot', reminder:'Letzte Erinnerung zur Abstimmung', pending:'Bestätige deine Verfügbarkeit', lineup_review:'🗳️ Aufstellung zur Bewertung', lineup_suggestion:'💡 Änderung an der Aufstellung', lineup_selected:'🎉 Du bist in der Startelf!', lineup_not_selected:'⚽ Aufstellung veröffentlicht', cancelledBody:'Dein Verein hat dieses Aufgebot abgesagt. Eine Abstimmung ist nicht mehr möglich.', publishedBody:'Halte diese Benachrichtigung gedrückt, um Verfügbar, Nicht verfügbar oder Ersatz zu wählen.', readOnly:'Dein Verein hat ein Aufgebot erstellt. Öffne ConvoSquad, um es anzusehen.', reminderBody:'Du hast noch nicht geantwortet. Halte diese Benachrichtigung gedrückt, um Verfügbar, Nicht verfügbar oder Ersatz zu wählen.', pendingBody:'Ein Aufgebot wartet auf deine Antwort. Halte diese Benachrichtigung gedrückt, um zu antworten.', available:'Verfügbar', unavailable:'Nicht verfügbar', backup:'Ersatz', player:'Ein Spieler', voted:'hat abgestimmt' },
 fr: { lineup_instruction:'Tu as des consignes pour cette convocation', instructionBody:'Ton capitaine t’a laissé des consignes. Ouvre « Mes consignes » pour les consulter.', evaluation_deadline:"Dernières heures pour évaluer", evaluationDeadlineBody:"Évalue tes joueurs lors de leur dernière convocation avant la fin du délai !", club_join_request:"Nouvelle demande d’adhésion", joinRequestBody:"souhaite rejoindre", reviewRequests:"Consulte les demandes en attente.", club_approved:"Demande acceptée", admissionBody:"vous a admis dans son club. Vous pouvez maintenant accéder à ses convocations.", evaluation:'Il est temps d’évaluer les joueurs', evaluationBody:'Tu peux maintenant évaluer les joueurs de cette convocation. Ouvre ConvoSquad pour les noter.', cancelled:'Convocation annulée', vote:'Nouvelle réponse à votre convocation', published:'Nouvelle convocation', reminder:'Dernier rappel pour voter', pending:'Confirmez votre disponibilité', lineup_review:'🗳️ Composition à évaluer', lineup_suggestion:'💡 Changement suggéré', lineup_selected:'🎉 Vous êtes dans le onze !', lineup_not_selected:'⚽ Composition publiée', cancelledBody:'Votre club a annulé cette convocation. Le vote est fermé.', publishedBody:'Maintenez cette notification pour choisir Disponible, Indisponible ou Remplaçant.', readOnly:'Votre club a une convocation. Ouvrez ConvoSquad pour la consulter.', reminderBody:'Vous n’avez pas encore répondu. Maintenez cette notification pour choisir Disponible, Indisponible ou Remplaçant.', pendingBody:'Une convocation attend votre réponse. Maintenez cette notification pour choisir votre réponse.', available:'Disponible', unavailable:'Indisponible', backup:'Remplaçant', player:'Un joueur', voted:'a voté' },
 it: {"lineup_instruction":"Hai indicazioni per questa convocazione","instructionBody":"Il capitano ti ha lasciato delle indicazioni. Apri «Le mie indicazioni» per leggerle.","evaluation_deadline":"Ultime ore per valutare","evaluationDeadlineBody":"Valuta i giocatori della tua ultima convocazione prima che scada il tempo!","club_join_request":"Nuova richiesta di accesso","joinRequestBody":"vuole unirsi a","reviewRequests":"Controlla le richieste in attesa.","club_approved":"Richiesta accettata","admissionBody":"ti ha accettato nel suo club. Ora puoi accedere alle sue convocazioni.","evaluation":"È il momento di valutare i giocatori","evaluationBody":"Ora puoi valutare i giocatori di questa convocazione. Apri ConvoSquad per dare i tuoi voti.","cancelled":"Convocazione annullata","vote":"Nuova risposta alla tua convocazione","published":"Nuova convocazione","reminder":"Ultimo promemoria per rispondere","pending":"Conferma la tua disponibilità","lineup_review":"🗳️ Nuova formazione da valutare","lineup_suggestion":"💡 Modifica suggerita a una formazione","lineup_selected":"🎉 Complimenti, sei negli 11 titolari!","lineup_not_selected":"⚽ Formazione pubblicata","cancelledBody":"Il tuo club ha annullato questa convocazione. Non è più possibile rispondere.","publishedBody":"Tieni premuta la notifica per scegliere Disponibile, Non disponibile o Backup.","readOnly":"Il tuo club ha una convocazione. Apri ConvoSquad per consultarla.","reminderBody":"Non hai ancora risposto. Tieni premuta la notifica per scegliere Disponibile, Non disponibile o Backup.","pendingBody":"Una convocazione attende la tua risposta. Tieni premuta la notifica per rispondere.","available":"Disponibile","unavailable":"Non disponibile","backup":"Backup","player":"Un giocatore","voted":"ha risposto"},
 pt: {"lineup_instruction":"Tem indicações para esta convocatória","instructionBody":"O seu capitão deixou-lhe indicações. Abra «As minhas indicações» para as consultar.","evaluation_deadline":"Últimas horas para avaliar","evaluationDeadlineBody":"Avalie os jogadores da última convocatória antes de terminar o prazo!","club_join_request":"Novo pedido de adesão","joinRequestBody":"quer juntar-se a","reviewRequests":"Consulte os pedidos pendentes.","club_approved":"Pedido aceite","admissionBody":"aceitou a sua entrada no clube. Já pode aceder às convocatórias.","evaluation":"Está na hora de avaliar os jogadores","evaluationBody":"Já pode avaliar os jogadores desta convocatória. Abra o ConvoSquad para atribuir as suas notas.","cancelled":"Convocatória cancelada","vote":"Nova resposta à sua convocatória","published":"Nova convocatória","reminder":"Último lembrete para responder","pending":"Confirme a sua disponibilidade","lineup_review":"🗳️ Novo onze para avaliar","lineup_suggestion":"💡 Alteração sugerida num onze","lineup_selected":"🎉 Parabéns, está no onze titular!","lineup_not_selected":"⚽ Onze publicado","cancelledBody":"O seu clube cancelou esta convocatória. Já não é possível responder.","publishedBody":"Mantenha esta notificação premida para escolher Disponível, Indisponível ou Backup.","readOnly":"O seu clube tem uma convocatória. Abra o ConvoSquad para a consultar.","reminderBody":"Ainda não respondeu. Mantenha esta notificação premida para escolher Disponível, Indisponível ou Backup.","pendingBody":"Há uma convocatória à espera da sua resposta. Mantenha esta notificação premida para responder.","available":"Disponível","unavailable":"Indisponível","backup":"Backup","player":"Um jogador","voted":"respondeu"},
} as const;
const trialCopy = {
  es: { title: 'Prueba programada', body: 'Recuerda que hoy tienes a {{name}} de prueba.' },
  en: { title: 'Scheduled trial', body: 'Remember that {{name}} is on trial today.' },
  de: { title: 'Probetraining geplant', body: 'Denk daran, dass {{name}} heute zum Probetraining kommt.' },
  fr: { title: 'Essai prévu', body: 'Rappelle-toi que {{name}} vient faire un essai aujourd’hui.' },
  it: { title: 'Provino programmato', body: 'Ricorda che oggi hai il provino di {{name}}.' },
  pt: { title: 'Experiência agendada', body: 'Lembra-te de que hoje tens {{name}} à experiência.' },
} as const;
export function trialReminderCopy(language: string, name: string) {
  const match = trialCopy[language === 'en' || language === 'de' || language === 'fr' || language === 'it' || language === 'pt' ? language : 'es'];
  return { title: match.title, body: '🤔 ' + match.body.replace('{{name}}', () => name) };
}
export function pushCopy(language: string | null | undefined) { return copy[language === 'en' || language === 'de' || language === 'fr' || language === 'it' || language === 'pt' ? language : 'es']; }

const missingLineupCopy = {
  es: { title: 'El 11 aún no está publicado', body: 'La convocatoria está a punto de empezar. Entra y publica la alineación.' },
  en: { title: 'Starting XI not published yet', body: 'The call-up is about to start. Open it and publish the lineup.' },
  de: { title: 'Startelf noch nicht veröffentlicht', body: 'Das Aufgebot beginnt gleich. Öffne es und veröffentliche die Aufstellung.' },
  fr: { title: 'Onze de départ non publié', body: 'La convocation va bientôt commencer. Ouvre-la et publie la composition.' },
  it: { title: 'Formazione non ancora pubblicata', body: 'La convocazione sta per iniziare. Aprila e pubblica la formazione.' },
  pt: { title: 'Onze inicial ainda não publicado', body: 'A convocatória está prestes a começar. Abre-a e publica o onze.' },
} as const;
export function missingLineupReminderCopy(language: string, clubName: string | null | undefined) {
  const match = missingLineupCopy[language === 'en' || language === 'de' || language === 'fr' || language === 'it' || language === 'pt' ? language : 'es'];
  return { title: match.title, body: clubName ? clubName.slice(0,100) + ': ' + match.body : match.body };
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type PushEventInput = { clubId: string; callUpId: string | null; eventKey: string; kind: 'published' | 'pending' | 'reminder' | 'vote' | 'cancelled' | 'evaluation' | 'evaluation_deadline' | 'club_approved' | 'club_join_request' | 'lineup_review' | 'lineup_suggestion' | 'lineup_selected' | 'lineup_not_selected' | 'lineup_instruction' | 'trial_reminder' | 'lineup_missing'; scheduledStart?: string | null; clubName?: string | null; actorEaId?: string | null; availability?: string | null; lineupDraftId?: string | null; lineupDraftTitle?: string | null };
export function parsePushEvent(data: unknown): PushEventInput | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  if (Object.keys(data).some(key => !['clubId','callUpId','eventKey','kind'].includes(key))) return null;
  if (!('clubId' in data) || typeof data.clubId !== 'string' || !uuid.test(data.clubId) || !('callUpId' in data) || typeof data.callUpId !== 'string' || !uuid.test(data.callUpId)) return null;
  if (!('eventKey' in data) || typeof data.eventKey !== 'string' || !data.eventKey.trim() || data.eventKey.length > 200 || !('kind' in data) || (data.kind !== 'published' && data.kind !== 'pending' && data.kind !== 'reminder')) return null;
  return { clubId: data.clubId.toLowerCase(), callUpId: data.callUpId.toLowerCase(), eventKey: data.eventKey, kind: data.kind };
}
export function authorizedWorker(header: string | null, secret: string | undefined): boolean {
  if (!secret || secret.length < 32 || !header?.startsWith('Bearer ')) return false;
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(header.slice(7)), digest(secret));
}
export function pushMessage(event: PushEventInput, token: string, recipientUserId?: string | null, canVote = true, language = 'es') {
  const text = pushCopy(language);
  if (event.kind === 'lineup_missing') return {
    to: token, ...missingLineupReminderCopy(language, event.clubName), channelId: 'call-ups', sound: 'default',
    // Expire at kickoff rather than delivering a delayed prompt for a past call-up.
    expiration: Math.floor(Date.parse(event.scheduledStart ?? '') / 1000) || Math.floor(Date.now() / 1000),
    data: { type: 'call_up', clubId: event.clubId, callUpId: event.callUpId, kind: 'lineup_missing', ...(recipientUserId ? { userId: recipientUserId } : {}) },
  };
  if (event.kind === 'trial_reminder') return {
    to: token, ...trialReminderCopy(language, event.actorEaId?.slice(0, 64) || text.player),
    channelId: 'call-ups', sound: 'default', ttl: 900,
    data: { type: 'trial_reminder', clubId: event.clubId, ...(recipientUserId ? { userId: recipientUserId } : {}) },
  };
  if (event.kind === 'lineup_instruction') return {
    to: token, title: text.lineup_instruction, body: text.instructionBody,
    channelId: 'call-ups', sound: 'default',
    data: { type: 'call_up', clubId: event.clubId, callUpId: event.callUpId, kind: 'lineup_instruction', ...(recipientUserId ? { userId: recipientUserId } : {}) },
  };
  if (event.kind === 'club_join_request') return {
    to: token, title: text.club_join_request,
    body: `${event.actorEaId?.slice(0, 100) ?? text.player} ${text.joinRequestBody} ${event.clubName?.slice(0, 100) ?? 'ConvoSquad'}. ${text.reviewRequests}`,
    channelId: 'call-ups', sound: 'default',
    data: { type: 'club_join_request', clubId: event.clubId, ...(recipientUserId ? { userId: recipientUserId } : {}) },
  };
  if (event.kind === 'club_approved') return {
    to: token, title: text.club_approved, body: `${event.clubName?.slice(0, 100) ?? 'ConvoSquad'} ${text.admissionBody}`,
    channelId: 'call-ups', sound: 'default',
    data: { type: 'club_approved', clubId: event.clubId, ...(recipientUserId ? { userId: recipientUserId } : {}) },
  };
  if (event.kind === 'lineup_review' || event.kind === 'lineup_suggestion') return {
    to: token, title: text[event.kind],
    body: event.kind === 'lineup_review'
      ? `🗳️ ${event.actorEaId?.slice(0, 100) ?? text.player} ha solicitado valoración para ${event.lineupDraftTitle?.slice(0, 80) ?? 'una alineación'} de ${event.clubName?.slice(0, 100) ?? 'tu club'}. Entra y valora.`
      : `💡 ${event.actorEaId?.slice(0, 100) ?? text.player} sugiere un cambio para ${event.lineupDraftTitle?.slice(0, 80) ?? 'una alineación'} de ${event.clubName?.slice(0, 100) ?? 'tu club'}. Entra y valora.`,
    channelId: 'call-ups', sound: 'default', data: { type: 'call_up', clubId: event.clubId, callUpId: event.callUpId, ...(recipientUserId ? { userId: recipientUserId } : {}), kind: 'lineup_review', ...(event.lineupDraftId ? { draftId: event.lineupDraftId } : {}) },
  };
  if (event.kind === 'lineup_selected' || event.kind === 'lineup_not_selected') return {
    to: token, title: text[event.kind], body: event.kind === 'lineup_selected'
      ? `🎉 ¡Enhorabuena! ${event.clubName?.slice(0, 100) ?? 'Tu club'} te ha seleccionado para formar parte de su 11.`
      : `⚽ ${event.clubName?.slice(0, 100) ?? 'Tu club'} ha publicado la alineación. Esta vez no entras en el 11.`,
    channelId: 'call-ups', sound: 'default', data: { type: 'call_up', clubId: event.clubId, callUpId: event.callUpId, ...(recipientUserId ? { userId: recipientUserId } : {}) },
  };
  return {
    to: token, title: text[event.kind],
    body: event.kind === 'evaluation_deadline' ? text.evaluationDeadlineBody : event.kind === 'evaluation' ? text.evaluationBody : event.kind === 'cancelled' ? text.cancelledBody : event.kind === 'vote'
      ? `${event.actorEaId?.slice(0, 100) ?? text.player} ${text.voted}: ${event.availability === 'available' ? text.available : event.availability === 'unavailable' ? text.unavailable : text.backup}.`
      : event.kind === 'published' ? (canVote ? text.publishedBody : text.readOnly) : event.kind === 'reminder' ? text.reminderBody : text.pendingBody,
    channelId: 'call-ups', sound: 'default', ...(['published', 'pending', 'reminder'].includes(event.kind) && canVote ? { categoryId: 'call_up_availability' } : {}),
    data: { type: 'call_up', clubId: event.clubId, callUpId: event.callUpId, ...(recipientUserId ? { userId: recipientUserId } : {}), ...(event.kind === 'cancelled' ? { kind: 'cancelled' } : {}), ...(event.kind === 'evaluation' || event.kind === 'evaluation_deadline' ? { kind: event.kind } : {}) },
  };
}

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

Deno.serve(async request => {
  if (!authorizedWorker(request.headers.get('authorization'), Deno.env.get('PUSH_WORKER_SECRET'))) return new Response('No autorizado', { status: 401 });
  if (request.method !== 'POST') return new Response('Método no permitido', { status: 405 });
  const url = Deno.env.get('SUPABASE_URL'), key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) return new Response('Configuración de servidor incompleta', { status: 503 });
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const store: ReminderStore = {
    async prepare() {
      const { error } = await client.rpc('prepare_due_call_up_reminders', { p_limit: 100 });
      if (error) throw new Error('No se pudieron preparar avisos');
      // Trial scheduling is additive; any failure must not block existing pushes.
      const trials = await client.rpc('prepare_due_trial_reminders', { p_limit: 100 });
      if (trials.error) console.error('Trial reminders could not be prepared');
    },
    async events() {
      const { data, error } = await client.from('push_events').select('id,club_id,call_up_id,event_key,kind,scheduled_start,club_name_snapshot,actor_ea_id,vote_availability,lineup_draft_id,lineup_draft_title,push_deliveries!inner(state)')
        .eq('push_deliveries.state', 'pending').order('created_at').limit(10);
      if (error || !data) throw new Error('No se pudo consultar la cola');
      return data;
    },
    async claim(id) {
      const { data, error } = await client.rpc('claim_push_deliveries', { p_event_id: id, p_limit: 100 });
      if (error || !data) throw new Error('No se pudieron reservar avisos');
      const deliveries = data as Awaited<ReturnType<ReminderStore['claim']>>;
      const ids = [...new Set(deliveries.flatMap(delivery => delivery.user_id ? [delivery.user_id] : []))];
      const { data: profiles } = await client.from('profiles').select('id,preferred_language').in('id', ids);
      const languages = new Map<string, string | null>((profiles ?? []).map((profile: { id: string; preferred_language: string | null }) => [profile.id, profile.preferred_language]));
      return deliveries.map(delivery => ({ ...delivery, preferred_language: delivery.user_id ? languages.get(delivery.user_id) ?? 'es' : 'es' }));
    },
    async finish(id, state, ticketId) {
      const { error } = await client.rpc('finish_push_delivery', { p_delivery_id: id, p_state: state, p_ticket_id: ticketId });
      if (error) throw new Error('No se pudo registrar el resultado');
    },
  };
  try {
    const counts = await dispatchReminders(store, async messages => {
      const accessToken = Deno.env.get('EXPO_ACCESS_TOKEN');
      const response = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
        body: JSON.stringify(messages), signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw new Error('Respuesta de Expo no confirmada');
      return response.json();
    });
    return Response.json({ ...counts, delivered: false });
  } catch { return new Response('No se pudo completar el procesamiento de avisos', { status: 503 }); }
});

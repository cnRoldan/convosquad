import { EaMatchReview } from '@/features/call-ups/ea-match-review';
import { useClubAnalyticsAccess } from '@/features/clubs/premium-analytics';
import { t, useLanguage } from '@/features/i18n/runtime';
import { endInstant } from '@/features/call-ups/end-time';
import { callUpHasEnded, callUpStatusLabel } from '@/features/call-ups/lifecycle';
import { CallUpStatusLabel } from '@/features/call-ups/status-label';
import { votingDeadlinePassed } from '@/features/call-ups/closing-time';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { headerBackOptions } from '@/components/header-back-options';
import { Body, Button, Heading, Message, Options, Screen } from '@/components/ui';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { IconButton } from '@/components/icon-button';
import { useClub } from '@/features/clubs/club-context';
import { useAuth } from '@/features/auth/auth-context';
import { CompactRoster } from '@/features/call-ups/compact-roster';
import { responseCooldown } from '@/features/call-ups/last-notice';
import { DecisionLock } from '@/features/call-ups/decision-lock';
import { AvailabilityActions } from '@/features/call-ups/availability-actions';
import { canRespondToPlayer } from '@/features/call-ups/list-model';
import type { CallUpPlayer } from '@/features/call-ups/list-model';
import { listCallUpContacts } from '@/features/call-ups/contacts';
import { CallUpTrialActions } from '@/features/trials/call-up-trial-actions';
import { CallUpTrialForm } from '@/features/trials/call-up-trial-form';
import { GuestAvailability, type GuestVoteMode } from './guest-availability';
import { IncludeRosterGuest } from './include-roster-guest';
import { AidsSection } from '@/features/call-ups/aids-section';
import { CallUpAdministration } from '@/features/call-ups/administration';
import { CallUpInfoDialog } from '@/features/call-ups/call-up-info-dialog';
import { availabilityLabels, responseOptions, callUpErrorMessage } from '@/features/call-ups/availability';
import { clubLocalDateTime } from '@/features/call-ups/local-time';
import { useCallUpSync } from '@/features/call-ups/use-call-up-sync';
import { getCallUp, getCallUpCreator, listCurrentCallUps, listCallUpPlayers, listCallUpTrials, listAids, listGuestVotes, respondToCallUp } from '@/features/call-ups/service';
import { useResource } from '@/hooks/use-resource';
import { formatCallUpStart } from '@/lib/format';
import { colors } from '@/theme';
import type { Tables } from '@/types/database';
import { LineupInstructionsButton } from '@/features/lineups/instructions';
import { readRatingLineup } from '@/features/ratings/service';
import { activateLineupAccess } from '@/features/lineups/service';

type LateVote = {
  scope: string;
  entryId: string;
  from: CallUpPlayer['availability'];
  to: typeof responseOptions[number];
  voteVersion: number | undefined;
  callVersion: number;
};

export function CallUpScreen({ historicalRoute = false }: { historicalRoute?: boolean }) {
  useLanguage();
  const { id: routeId, history, chronicle: openChronicle, instructions: openInstructions } = useLocalSearchParams<{ id?: string; history?: string; chronicle?: string; instructions?: string }>();
  const id = routeId || undefined;
  const { activeClub, currentMembership, upcomingCallUp, roster, rosterVersion, refreshRoster } = useClub(); const { session, isDemo } = useAuth();
  const analytics = useClubAnalyticsAccess();
  const clubId = activeClub?.id; const admin = currentMembership?.role === 'admin';
  const scope = `${session?.user.id}:${clubId}:${isDemo}`;
  const selectionScope = `${scope}:${id ?? ''}`;
  const [deletedCallIds, setDeletedCallIds] = useState<string[]>([]);
  const [selection, setSelection] = useState<{ scope: string; id: string } | null>(null);
  const [clock, setClock] = useState(Date.now);
  useEffect(() => { const timer = setInterval(() => setClock(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const [lastResponse, setLastResponse] = useState<{ scope: string; at: string } | null>(null);
  const [notice, setNotice] = useState('');
  const mutationLock = useRef(false);
  const [responseMessage, setResponseMessage] = useState<{ scope: string; text: string; availability?: CallUpPlayer['availability']; error: boolean } | null>(null);
  const [pending, setPending] = useState<{ scope: string; id: string; availability: CallUpPlayer['availability']; saving: boolean; source: unknown } | null>(null);
  const [lateVote, setLateVote] = useState<LateVote | null>(null);
  useFocusEffect(useCallback(() => () => setLateVote(null), []));
  const [showInfo, setShowInfo] = useState(false);
  const [openingLineup, setOpeningLineup] = useState(false);
  const localDate = clubLocalDateTime(activeClub?.timezone ?? 'Europe/Madrid').date;
  const enabled = Boolean(session && clubId && !isDemo);
  const loadCalls = useCallback(() => clubId ? listCurrentCallUps(clubId) : Promise.resolve([]), [clubId]);
  const calls = useResource(`calls:${scope}:${localDate}:${rosterVersion}`, loadCalls, enabled);
  // Discard deleted IDs even before the list refresh and route updates finish.
  const availableCalls = calls.data?.filter(row => !deletedCallIds.includes(row.id) && !callUpHasEnded(row, clock));
  const candidate = selection?.scope === selectionScope ? selection.id : id;
  const chosen = candidate && !deletedCallIds.includes(candidate) ? candidate : undefined;
  const callId = isDemo ? upcomingCallUp?.id : chosen ?? availableCalls?.find(row => row.status === 'open' || row.status === 'closed')?.id ?? availableCalls?.[0]?.id;
  const load = useCallback(async () => {
    if (!clubId || !callId) return null;
    const call = await getCallUp(clubId, callId);
    const [players, trials, aids, creator] = await Promise.all([
      listCallUpPlayers(callId), listCallUpTrials(callId, admin), listAids(callId), getCallUpCreator(call.created_by),
    ]);
    return { call, players, trials, aids, creator };
  }, [clubId, callId, admin]);
  const snapshots = useResource(`call-snapshot:${scope}:${admin}:${callId}:${rosterVersion}`, load, enabled && Boolean(callId));
  const loadGuestVotes = useCallback(() => callId ? listGuestVotes(callId) : Promise.resolve(null), [callId]);
  const guestVotes = useResource(`guest-votes:${scope}:${callId}:${rosterVersion}`, loadGuestVotes, enabled && Boolean(callId));
  const guestsSupported = guestVotes.data !== null && !guestVotes.error;
  const loadContacts = useCallback(() => callId ? listCallUpContacts(callId) : Promise.resolve([]), [callId]);
  const contacts = useResource(`contacts:${scope}:${callId}:${rosterVersion}`, loadContacts, enabled && admin && Boolean(callId));
  const latestSnapshot = useRef(snapshots.data);
  useEffect(() => { latestSnapshot.current = snapshots.data; }, [snapshots.data]);
  const demoCall: Tables<'call_ups'> | null = isDemo && upcomingCallUp ? {
    id: upcomingCallUp.id, club_id: upcomingCallUp.clubId, starts_at: upcomingCallUp.startsAt,
    local_date: clubLocalDateTime(upcomingCallUp.timezone, new Date(upcomingCallUp.startsAt)).date,
    ends_at: upcomingCallUp.endsAt ?? endInstant(clubLocalDateTime(upcomingCallUp.timezone, new Date(upcomingCallUp.startsAt)).date, '00:00', upcomingCallUp.timezone, upcomingCallUp.startsAt), evaluation_at: null, status_version: 0, last_notice_at: null, closes_at: null, timezone: upcomingCallUp.timezone, status: 'open', created_by: null, created_at: upcomingCallUp.startsAt, updated_at: upcomingCallUp.startsAt,
  } : null;
  const call = isDemo ? demoCall : snapshots.data?.call;
  const historical = historicalRoute || history === '1' || Boolean(call && callUpHasEnded(call, clock));
  const loadRatingLineup = useCallback(() => callId ? readRatingLineup(callId) : Promise.resolve(null), [callId]);
  const ratingLineup = useResource(`rating-lineup:${scope}:${callId}:${call?.updated_at}`, loadRatingLineup, enabled && admin && historical && Boolean(callId && call?.evaluation_at));
  function returnToCurrent() {
    if (historicalRoute) {
      if (router.canGoBack()) router.back();
      else router.replace('/call-up-history');
      return;
    }
    setSelection(null); setResponseMessage(null); setLateVote(null); setNotice('');
    router.setParams({ id: undefined, history: undefined });
  }
  const sourcePlayers = useMemo<CallUpPlayer[]>(() => isDemo ? upcomingCallUp?.responses.map(row => ({ id: row.id, eaId: row.displayName, category: row.category, sortOrder: row.sortOrder, availability: row.status, userId: roster.find(player => player.id === row.id)?.userId ?? null, jersey: roster.find(player => player.id === row.id)?.jerseyNumber ?? null })) ?? []
    : snapshots.data?.players.map(row => ({ id: row.id, eaId: row.ea_id_snapshot, category: row.category_snapshot, sortOrder: row.sort_order_snapshot, availability: row.availability, userId: row.user_id, jersey: row.jersey_number_snapshot, decisionLocked: Boolean(row.decision_locked) })) ?? [], [isDemo, upcomingCallUp?.responses, snapshots.data?.players, roster]);
  const responseScope = `${scope}:${callId}`;
  const currentPending = pending?.scope === responseScope ? pending : null;
  const players = useMemo(() => currentPending && (currentPending.saving || currentPending.source === snapshots.data) ? sourcePlayers.map(player => player.id === currentPending.id ? { ...player, availability: currentPending.availability } : player) : sourcePlayers, [sourcePlayers, currentPending, snapshots.data]);
  const { reload: reloadCalls } = calls; const { reload: reloadSnapshots } = snapshots; const { reload: reloadContacts } = contacts; const { reload: reloadRatingLineup } = ratingLineup; const { reload: reloadGuests } = guestVotes;
  const refresh = useCallback(() => { reloadCalls(); reloadSnapshots(); reloadContacts(); reloadRatingLineup(); reloadGuests(); }, [reloadCalls, reloadSnapshots, reloadContacts, reloadRatingLineup, reloadGuests]);
  const [manualRefresh, setManualRefresh] = useState(false);
  const isRefreshing = calls.isLoading || snapshots.isLoading || contacts.isLoading || guestVotes.isLoading;
  const refreshManually = useCallback(() => {
    setManualRefresh(true);
    refresh();
  }, [refresh]);
  if (manualRefresh && !isRefreshing) setManualRefresh(false);
  // Background reads keep the same-scope snapshot mounted. Only show an in-flow
  // loader when entering a call-up whose data has not arrived yet.
  const loadingFirstSnapshot = !call && ((calls.isLoading && !calls.data) || (snapshots.isLoading && !snapshots.data));
  function handleDeleted(deletedId: string) {
    setDeletedCallIds(ids => [...ids, deletedId]);
    returnToCurrent();
    setLastResponse(null); setPending(null);
    setNotice('Convocatoria eliminada.');
    refreshRoster(); reloadCalls();
  }
  useCallUpSync(scope, clubId, enabled, refresh, guestsSupported);
  const respond = useCallback(async (entryId: string, availability: typeof responseOptions[number], confirmed = false) => {
    const player = sourcePlayers.find(row => row.id === entryId);
    const now = Date.now();
    if (historical || mutationLock.current || !call || !player || player.availability === availability || snapshots.isLoading || snapshots.error || !canRespondToPlayer(player, session?.user.id, call, clubLocalDateTime(call.timezone).date, isDemo, now, availability)) return;
    const ownSnapshot = snapshots.data?.players.find(row => row.id === entryId);
    if (Math.max(responseCooldown(lastResponse?.scope === responseScope ? lastResponse.at : null), responseCooldown(ownSnapshot?.auto_response ? null : ownSnapshot?.responded_at))) return;
    if (!confirmed && (call.status === 'closed' || votingDeadlinePassed(call, now))) {
      setLateVote({ scope: responseScope, entryId, from: player.availability, to: availability,
        voteVersion: ownSnapshot?.availability_version, callVersion: call.status_version });
      return;
    }
    mutationLock.current = true;
    setPending({ scope: responseScope, id: entryId, availability, saving: true, source: snapshots.data });
    setResponseMessage({ scope: responseScope, text: "Guardando respuesta…", error: false });
    try {
      const result = await respondToCallUp(entryId, availability);
      setPending({ scope: responseScope, id: entryId, availability: result.availability, saving: false, source: latestSnapshot.current });
      if (result.responded_at) setLastResponse({ scope: responseScope, at: result.responded_at });
      reloadSnapshots();
      setResponseMessage({ scope: responseScope, text: "Tu respuesta: {{v0}}.", availability: result.availability, error: false });
    } catch (cause) {
      setPending(null);
      setResponseMessage({ scope: responseScope, text: callUpErrorMessage(cause, 'response'), error: true });
      refresh();
    } finally { mutationLock.current = false; }
  }, [historical, sourcePlayers, call, snapshots.isLoading, snapshots.error, snapshots.data, session?.user.id, isDemo, responseScope, reloadSnapshots, refresh, lastResponse]);
  const ownPlayer = players.find(player => player.userId === session?.user.id);
  const ownSnapshot = snapshots.data?.players.find(row => row.user_id === session?.user.id);
  const remaining = Math.max(responseCooldown(lastResponse?.scope === responseScope ? lastResponse.at : null, clock), responseCooldown(ownSnapshot?.auto_response ? null : ownSnapshot?.responded_at, clock));
  // Keep keys and domain values in state; translate only when rendering so
  // existing feedback follows language changes, even after the vote is closed.
  const responseFeedback = responseMessage?.scope === responseScope ? {
    ...responseMessage,
    text: t(responseMessage.text, responseMessage.availability ? { v0: t(availabilityLabels[responseMessage.availability]) } : undefined),
  } : null;
  const votingClosed = Boolean(call && (call.status === 'closed' || (call.status === 'open' && (votingDeadlinePassed(call, clock) || callUpHasEnded(call, clock)))));
  const confirmVote = !historical && votingClosed && !snapshots.error && lateVote?.scope === responseScope
    && ownSnapshot?.id === lateVote.entryId && ownSnapshot.availability_version === lateVote.voteVersion
    && ownSnapshot.availability === lateVote.from && call?.status_version === lateVote.callVersion ? lateVote : null;
  const guestVoteMode: GuestVoteMode = !guestsSupported || !admin || !call || isDemo || historical || call.status === 'cancelled' ? 'read-only'
    : 'editable';
  const trialIds = new Set(snapshots.data?.trials.map(trial => trial.id));
  const aidIds = new Set(snapshots.data?.aids.map(aid => aid.id));
  const trialVotes = new Set(guestVotes.data?.flatMap(vote => vote.trial_id && trialIds.has(vote.trial_id) ? [vote.trial_id] : []));
  const aidVotes = new Set(guestVotes.data?.flatMap(vote => vote.aid_id && aidIds.has(vote.aid_id) ? [vote.aid_id] : []));
  const decisionLock = !isDemo && !historical && clubId && call && ownPlayer && !snapshots.error ? <DecisionLock votingClosed={votingClosed} clubId={clubId} entryId={ownPlayer?.id}
    availability={ownPlayer?.availability ?? 'unanswered'} canEnable={Boolean(ownPlayer && ownPlayer.availability !== 'unanswered' && call?.status !== 'cancelled')}
    pendingVote={Boolean(currentPending?.saving)} revision={ownSnapshot?.updated_at ?? ''} onChanged={reloadSnapshots} /> : null;
  const availabilityFooter = !historical && ownPlayer && call && !snapshots.error && responseOptions.some(status => canRespondToPlayer(ownPlayer, session?.user.id, call, clubLocalDateTime(call.timezone).date, isDemo, clock, status))
    ? <AvailabilityActions votingClosed={votingClosed} decisionLock={decisionLock} player={ownPlayer} disabled={Boolean(currentPending?.saving) || snapshots.isLoading || remaining > 0}
      feedback={remaining > 0 ? { text: t("Podrás cambiar tu voto en {{v0}} s.", { v0: remaining }), error: false } : responseFeedback} onRespond={respond} /> : null;
  async function openLineup() {
    if (!call) return;
    if (!admin) { router.push({ pathname: '/lineup', params: { id: call.id } }); return; }
    setOpeningLineup(true);
    try {
      await activateLineupAccess(call.id);
      router.push({ pathname: '/lineup', params: { id: call.id } });
    } catch { setNotice('No se pudo abrir Tu 11. Inténtalo de nuevo.'); }
    finally { setOpeningLineup(false); }
  }
  return <Screen compact fill={!historical && !call && !loadingFirstSnapshot && !calls.error && !snapshots.error} headerShown={historical} footer={availabilityFooter} onRefresh={enabled ? refreshManually : undefined} refreshing={manualRefresh && isRefreshing}>
    {confirmVote ? <ConfirmDialog visible title={t("Cambiar voto")} dialogName={t("Cambiar voto")}
      description={t("Si confirmas, tu voto cambiará a «{{v0}}» y ya no podrás marcarte como Disponible en esta convocatoria.", { v0: t(availabilityLabels[confirmVote.to]) })}
      disabled={snapshots.isLoading || remaining > 0}
      onCancel={() => setLateVote(null)}
      onConfirm={() => { setLateVote(null); void respond(confirmVote.entryId, confirmVote.to, true); }} /> : null}
    <Stack.Screen options={{
      headerShown: historical,
      headerTitle: t('Convocatoria histórica'),
      headerShadowVisible: false,
      ...headerBackOptions(returnToCurrent, t(historicalRoute ? 'Historial de convocatorias' : 'Volver a la convocatoria actual')),
    }} />
    <Heading title={historical ? t("Convocatoria histórica") : t("Convocatoria")} subtitle={activeClub?.name ?? ''}
      action={<View style={styles.headingActions}>
        {!historical && admin ? <IconButton icon="history" label={t("Historial de convocatorias")} onPress={() => router.push('/call-up-history')} /> : null}
        {call ? <IconButton icon="info" label={t("Información de la convocatoria")} onPress={() => setShowInfo(true)} /> : null}
      </View>} />
    {!historical && availableCalls && availableCalls.length > 1 ? <Options value={callId ?? ''} options={availableCalls.map(row => ({ value: row.id, label: `${formatCallUpStart(row.starts_at, row.timezone)} · ${t(callUpStatusLabel(row, clock))}` }))} onChange={value => { setSelection({ scope: selectionScope, id: value }); setResponseMessage(null); setLateVote(null); setNotice(''); }} /> : null}
    {loadingFirstSnapshot ? <Body>{t("Cargando convocatoria…")}</Body> : null}
    {calls.error || snapshots.error ? <><Message error>{calls.error ?? snapshots.error}</Message><Button label={t("Reintentar")} onPress={refresh} /></> : null}
    {responseFeedback && !availabilityFooter ? <Message error={responseFeedback.error}>{responseFeedback.text}</Message> : null}
    {notice ? <Message>{notice}</Message> : null}
    {votingClosed && !availabilityFooter ? <Text accessibilityLiveRegion="polite" style={styles.finishedNotice}>{historical ? t("Convocatoria finalizada.") : t("Votación cerrada. La convocatoria sigue activa.")}</Text> : null}
    {call ? <>
      <Text style={styles.date}>{formatCallUpStart(call.starts_at, call.timezone)} · {call.timezone} · <CallUpStatusLabel label={callUpStatusLabel(call, clock, historical)} /></Text>
      {admin && analytics.data === true && enabled && clubId && callUpHasEnded(call, clock) && (call.status === 'open' || call.status === 'closed')
        ? <EaMatchReview key={`${scope}:${call.id}:${openChronicle ?? ''}`} clubId={clubId} callId={call.id} timezone={call.timezone} startsAt={call.starts_at} openChronicle={historicalRoute && openChronicle === '1'} /> : null}
      {admin && call.evaluation_at && historical && !ratingLineup.error && ratingLineup.data?.published ? <Button secondary label={t("Valorar jugadores")} onPress={() => router.push({ pathname: '/call-up-ratings', params: { id: call.id } })} /> : null}
      {votingClosed && !historical ? <Body>{t("El plazo para marcar Disponible ha terminado. Puedes elegir No disponible o Backup.")}</Body> : null}
      {!historical && (call.status === 'open' || call.status === 'closed') ? <Button label={openingLineup ? 'Abriendo Tu 11…' : admin ? t('¡Forma tu 11!') : t('Consulta el 11')} disabled={openingLineup} onPress={() => void openLineup()} /> : null}
      <LineupInstructionsButton key={`${call.id}:${openInstructions ?? ''}`} callId={call.id} captain={admin} initiallyOpen={openInstructions === '1'} />
      {admin && !historical ? <CallUpAdministration key={`${scope}:${call.id}:${call.updated_at}`} call={call} onDeleted={() => handleDeleted(call.id)} onSaved={(message, reset) => { if (reset) { setLastResponse(null); setPending(null); setResponseMessage(null); } setNotice(message ?? "Convocatoria actualizada. La fotografía y respuestas se conservan."); refreshRoster(); refresh(); }} /> : null}
      {admin && contacts.error ? <Message error>{t("No se pudieron cargar los teléfonos privados. Actualiza la convocatoria antes de editarlos.")}</Message> : null}
      {guestVotes.error ? <Message error>{guestVotes.error}</Message> : null}
      {snapshots.error ? <Body>{t("Respuestas no disponibles.")}</Body> : <CompactRoster key={responseScope} players={players}
        trials={snapshots.data?.trials ?? []} trialVotes={trialVotes} aidVoteCount={aidVotes.size}
        trialActions={trial => {
          const availability = <GuestAvailability callUpId={call.id} localDate={call.local_date} kind="trial" entryId={trial.id} name={trial.ea_id_snapshot}
            available={trialVotes.has(trial.id)} mode={guestVoteMode} disabled={snapshots.isLoading || guestVotes.isLoading} onSaved={reloadGuests} />;
          const phone = contacts.data?.find(contact => contact.trial_id === trial.id)?.phone ?? '';
          return admin && !isDemo ? <CallUpTrialActions key={`${trial.id}:${phone}`} trial={trial} phone={phone} availability={availability}
            editable={!historical && (call.status === 'open' || call.status === 'draft')} disabled={contacts.isLoading || Boolean(contacts.error)} onSaved={refresh} />
            : <View style={styles.guestRow}><Text style={styles.guestName}>{trial.ea_id_snapshot}</Text>{availability}</View>;
        }}
        trialEditor={!historical && admin && !isDemo && call.status !== 'cancelled' && clubId ? <>
          {guestVoteMode === 'editable' ? <IncludeRosterGuest clubId={clubId} callUpId={call.id} kind="trial" includedIds={snapshots.data?.trials.map(trial => trial.source_trial_id) ?? []} onSaved={refresh} /> : null}
          {call.status !== 'closed' ? <CallUpTrialForm callUpId={call.id} onSaved={() => { refreshRoster(); refresh(); }} /> : null}
        </> : null}
        aids={availableOnly => <AidsSection key={responseScope} callUpId={call.id} localDate={call.local_date} aids={snapshots.data?.aids ?? []} contacts={contacts.data ?? []}
          loading={snapshots.isLoading && !snapshots.data} refreshing={snapshots.isLoading} votesLoading={guestVotes.isLoading} contactDisabled={contacts.isLoading || Boolean(contacts.error)} voteMode={guestVoteMode}
          votes={aidVotes} availableOnly={availableOnly} onSaved={refresh}
          editable={!historical && admin && !isDemo && (call.status === 'open' || call.status === 'draft')} />} />}
      {isDemo ? <Body>{t("Convocatoria simulada · los cambios no se guardan.")}</Body> : null}
      <CallUpInfoDialog call={call} creator={snapshots.data?.creator ?? null} visible={showInfo} onClose={() => setShowInfo(false)} />
    </>  : !loadingFirstSnapshot && !calls.error && !snapshots.error ? <View style={!historical ? styles.emptyState : undefined}>
      {!historical && admin && availableCalls?.length === 0 ? <Pressable accessibilityRole="button" accessibilityLabel={t("Crear convocatoria")} onPress={() => router.push('/create-call-up')} style={styles.create}>
        <Text style={styles.createLabel}>{t("Crear convocatoria")}</Text>
      </Pressable> : null}
      <Text style={styles.emptyMessage}>{t("No hay convocatorias accesibles en este club.")}</Text>
    </View> : null}
  </Screen>;
}

const styles = StyleSheet.create({
  emptyState: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 20, paddingVertical: 40 },
  emptyMessage: { color: colors.muted, fontSize: 15, lineHeight: 23, textAlign: 'center' },
  headingActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  create: { width: '100%', maxWidth: 360, minHeight: 76, paddingHorizontal: 24, paddingVertical: 18, alignItems: 'center', justifyContent: 'center', borderRadius: 18, backgroundColor: colors.primary },
  createLabel: { color: colors.background, fontWeight: '800', fontSize: 21, textAlign: 'center' },
  finishedNotice: { color: colors.muted, fontSize: 14, lineHeight: 20, fontWeight: '700', padding: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 12 },
  guestRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  guestName: { flex: 1, minWidth: 0, color: colors.text, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  date: { color: colors.text, fontSize: 14, lineHeight: 20 },
});

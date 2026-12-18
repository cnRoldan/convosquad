import { useCallUpSync } from '@/features/call-ups/use-call-up-sync';
import { router, useFocusEffect } from 'expo-router';
import { activeIncidents, lineupIncidents } from '@/features/incidents/model';
import { listPlayerIncidents, type PlayerIncident } from '@/features/incidents/service';
import { useIncidentClock } from '@/features/incidents/use-incident-clock';
import { LineupIncidentsModal } from '@/features/incidents/components';
import { t } from '@/features/i18n/runtime';
import { useLeaveGuard } from '@/components/navigation-leave-guard';
import { goalkeeperNumberColor } from './kit-colors';
import { LineupInstructionsButton } from './instructions';
import { useAuth } from '@/features/auth/auth-context';
import { getPerformance } from '@/features/ratings/service';
import { useResource } from '@/hooks/use-resource';
import { suggestPlayers } from './suggestions';
import { lineupPositionExperience } from './service';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Platform, Modal, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { PlayerToken } from './player-token';
import { Body, Button, Card, Field, Screen } from '@/components/ui';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { IconButton } from '@/components/icon-button';
import { colors } from '@/theme';
import ColorPicker, { HueSlider, Panel1, Preview } from 'reanimated-color-picker';
import { LineupShareCard } from './share-card';
import { createPosterReadiness, type PosterAsset } from './poster-readiness';
import { getClubCrestUrl } from '@/features/clubs/crest';
import { getClubSettings, listClubMembers } from '@/features/clubs/service';
import { LineupPitch } from './pitch';
import { AddLineupPlayer, type GuestInput } from './add-player';
import { shareLineupImage } from './share-image';
import { requireSupabase } from '@/lib/supabase';
import { unwrap } from '@/lib/backend-result';
import { deleteLineupPreference, loadLineup, publishSharedLineup, readSharedLineup, saveSharedLineup, saveLineupPreference, setLineupPlayerColors, setLineupPositionLock, voteSharedLineup, type SharedLineup } from './service';
import { addToBench, manualBenchCandidates, applyLayout, applyPreset, assignPlayer, canPublish, layoutFromLineup, preset, refreshDraftAvailability, removeFromBench, sendToBench, type Candidate, type Preset, type Lineup, type LineupLayout } from './model';

import { mergeSharedWork, samePublishedWork, sameWorkValue } from './shared-state';

type SelectedPreset = Preset | 'custom' | null;
const formationPresets: { id: Preset; label: string }[] = [
  { id: '4-3-3', label: '4-3-3' }, { id: '4-4-2', label: '4-4-2' },
  { id: '4-4-2-diamond', label: '4-4-2 · Rombo' }, { id: '4-2-3-1', label: '4-2-3-1' },
  { id: '3-5-2', label: '3-5-2' }, { id: '3-5-2-one-pivot', label: '3-5-2 · 1 pivote' },
  { id: '3-5-2-two-pivots', label: '3-5-2 · 2 pivotes' },
];
const historyLimit = 50;

function isDraftWriteConflict(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === '40001'
    && 'message' in error && error.message === 'Draft changed by another captain';
}

export function LineupEditor({ clubId, clubName, crestPath, callId, captain }: { clubId: string; clubName: string; crestPath?: string | null | undefined; callId: string; captain: boolean }) {
  const { session } = useAuth();
  const [showRatings, setShowRatings] = useState(true);
  const loadRatings = useCallback(() => getPerformance(clubId, '3m'), [clubId]);
  const ratingHistory = useResource(`lineup-ratings:${session?.user.id}:${clubId}`, loadRatings, captain && Boolean(session));
  const historicalRatings = captain && showRatings && ratingHistory.data ? new Map(ratingHistory.data.map(row => [row.player_id, row.average_score])) : undefined;
  const historicalScore = (id: string | null | undefined) => historicalRatings && id ? historicalRatings.get(id) ?? null : undefined;
  const { width: windowWidth } = useWindowDimensions();
  const tablet = windowWidth >= 800;
  const leaveGuard = useLeaveGuard();
  const leaving = useSyncExternalStore(leaveGuard.subscribe, leaveGuard.snapshot, leaveGuard.snapshot);
  const baseline = useRef<Lineup | null>(null);
  const refreshVersion = useRef(0);
  const reloadVersion = useRef(0);
  const [document, setDocument] = useState<Lineup | null>(null);
  const [preference, setPreference] = useState<LineupLayout | null>(null);
  const [playerColor, setPlayerColor] = useState('#B4F16C');
  const [goalkeeperColor, setGoalkeeperColor] = useState('#F4A83A');
  const [customGoalkeeperColor, setCustomGoalkeeperColor] = useState('#F4A83A');
  const [jerseyColor, setJerseyColor] = useState('#0B1210');
  const [selectedPreset, setSelectedPreset] = useState<SelectedPreset>(null);
  const [history, setHistory] = useState<Lineup[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [incidents, setIncidents] = useState<PlayerIncident[]>([]);
  const [showIncidents, setShowIncidents] = useState(false);
  const [publishIncidents, setPublishIncidents] = useState<PlayerIncident[]>([]);
  const [publishError, setPublishError] = useState('');
  const incidentClock = useIncidentClock(incidents);
  const currentIncidents = captain ? activeIncidents(incidents, incidentClock) : [];
  const incidentPlayerIds = new Set(currentIncidents.flatMap(incident => incident.player_id ? [incident.player_id] : []));
  const selectedIncidents = lineupIncidents(document, currentIncidents, incidentClock);
  const currentPublishIncidents = activeIncidents(publishIncidents, incidentClock);
  const [instructions, setInstructions] = useState<Record<string, string>>({});
  const baselineInstructions = useRef<Record<string, string>>({});
  const [instructionTarget, setInstructionTarget] = useState<string | null>(null);
  const [instructionText, setInstructionText] = useState('');
  const [slot, setSlot] = useState<number | null>(null);
  const loadExperience = useCallback(() => lineupPositionExperience(callId), [callId]);
  const experience = useResource(`lineup-experience:${clubId}:${callId}`, loadExperience, captain && slot !== null);
  const suggestions = document && slot !== null ? suggestPlayers(document, slot, candidates, experience.data ?? []) : [];
  const [benchPlayer, setBenchPlayer] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [active,setActive]=useState(false);
  const [focused,setFocused]=useState(false);
  const [autoAdjusted,setAutoAdjusted]=useState(false);
  const [dragging,setDragging]=useState(false);
  const [layoutChanged,setLayoutChanged]=useState(false);
  const [positionLocked,setPositionLocked]=useState(false);
  const [dirty,setDirty]=useState(false);
  const [conflict,setConflict]=useState(false);
  const [confirmReload,setConfirmReload]=useState(false);
  const [sharing,setSharing]=useState(false);
  const [renderingPoster,setRenderingPoster]=useState(false);
  const [posterAssetLoaded,setPosterAssetLoaded]=useState<(asset: PosterAsset) => void>(() => () => undefined);
  const posterReadiness=useRef<ReturnType<typeof createPosterReadiness> | null>(null);
  useEffect(() => () => posterReadiness.current?.cancel(), []);
  const [shared,setShared]=useState<SharedLineup | null>(null);
  const [confirmPublish,setConfirmPublish]=useState(false);
  const [confirmKeepMine,setConfirmKeepMine]=useState(false);
  const [confirmReview,setConfirmReview]=useState(false);
  const writing = useRef(false);
  const showConflict = useCallback(() => {
    setConflict(true); setConfirmPublish(false); setConfirmReview(false); setMessage('');
  }, []);
  const [published,setPublished]=useState(false);
  const [captainCount,setCaptainCount]=useState(1);
  const [colorPicker,setColorPicker]=useState(false);
  const [editingColor,setEditingColor]=useState<'shirt' | 'jersey' | 'goalkeeper'>('shirt');
  const [customColor,setCustomColor]=useState('#B4F16C');
  const [customJerseyColor,setCustomJerseyColor]=useState('#0B1210');
  const shareImageRef = useRef<View>(null);
  const [shareCrestUrl, setShareCrestUrl] = useState<string | null>(null);
  const editable=captain && active && !shared?.readOnly && !busy && !sharing && !conflict;
  useFocusEffect(useCallback(() => {
    leaveGuard.setHandler(() => captain && dirty);
    const beforeUnload = (event: BeforeUnloadEvent) => { if (dirty) { event.preventDefault(); event.returnValue = ''; } };
    if (Platform.OS === 'web') window.addEventListener('beforeunload', beforeUnload);
    return () => {
      leaveGuard.setHandler(null);
      if (Platform.OS === 'web') window.removeEventListener('beforeunload', beforeUnload);
    };
  }, [leaveGuard, captain, dirty]));
  useFocusEffect(useCallback(() => {
    setFocused(true);
    return () => setFocused(false);
  }, []));
  function discardAndLeave() {
    setDocument(baseline.current);
    setInstructions(baselineInstructions.current);
    setHistory([]); setDirty(false); setLayoutChanged(false);
    setSelectedPreset(presetFor(baseline.current, preference));
    leaveGuard.proceed();
  }
  function change(next: Lineup, remember = true) {
    refreshVersion.current++;
    if (remember && document) setHistory(current => [...current, document].slice(-historyLimit));
    setDocument(next);
    setDirty(true);
  }
  function beginDrag() {
    if (document) setHistory(current => [...current, document].slice(-historyLimit));
  }
  function undo() {
    const previous = history.at(-1);
    if (!previous) return;
    refreshVersion.current++;
    setDocument(active ? refreshDraftAvailability(previous, candidates) : previous);
    setHistory(current => current.slice(0, -1));
    setDirty(true);
    setSelectedPreset(null);
    setLayoutChanged(true);
  }
  const activeDraft = shared?.draft ?? null;
  const hasPublished = Boolean(shared?.publishedDocument);
  const pendingPublication = Boolean(document && shared?.publishedDocument &&
    !samePublishedWork({document,instructions}, {document:shared.publishedDocument,instructions:shared.publishedInstructions}));
  const canSend = Boolean(editable && document && (dirty || autoAdjusted || pendingPublication || !hasPublished));
  const readWorkspace = useCallback(() => Promise.all([loadLineup(clubId,callId,captain),readSharedLineup(callId)]),[clubId,callId,captain]);
  const reload = useCallback(async () => {
    refreshVersion.current++;
    const version = ++reloadVersion.current;
    setBusy(true);
    try {
      const [data, remote] = await readWorkspace();
      if (version !== reloadVersion.current) return;
      const raw = remote.draft?.document ?? remote.publishedDocument ?? data.document;
      const loaded = raw && data.active ? refreshDraftAvailability(raw,data.candidates) : raw;
      const notes = remote.draft?.instructions ?? remote.publishedInstructions;
      baseline.current = loaded; baselineInstructions.current = notes;
      setAutoAdjusted(Boolean(remote.draft && loaded !== raw)); setInstructions(notes);
      setIncidents(data.incidents); setDocument(loaded); setHistory([]); setCandidates(data.candidates); setPreference(data.preference);
      setPlayerColor(data.playerColor); setJerseyColor(data.jerseyColor); setGoalkeeperColor(data.goalkeeperColor);
      setSelectedPreset(presetFor(loaded,data.preference)); setMessage(''); setActive(data.active); setPositionLocked(data.positionLocked);
      setDirty(false); setLayoutChanged(false); setConflict(false); setShared(remote);
    } catch (error) {
      if (version === reloadVersion.current) setMessage(typeof error === 'object' && error && 'code' in error && error.code === 'PGRST202'
        ? t('El editor compartido todavía no está disponible en este servidor.') : t('No se pudo cargar el once.'));
    } finally { if (version === reloadVersion.current) setBusy(false); }
  }, [readWorkspace]);
  useEffect(() => { const timer=setTimeout(()=>void reload(),0);return ()=>clearTimeout(timer); }, [reload]);
  useEffect(() => { void listClubMembers(clubId).then(rows => setCaptainCount(rows.filter(row => row.role === 'admin' && row.is_active).length)).catch(() => undefined); }, [clubId]);
  const refreshInBackground = useCallback(() => {
    if (!focused || busy || conflict || confirmPublish || confirmReview || writing.current || !document || !shared || dragging || adding || slot !== null || benchPlayer !== null) return;
    const version = ++refreshVersion.current;
    void readWorkspace().then(([data, remote]) => {
      if (version !== refreshVersion.current) return;
      const latest = remote.draft;
      if (remote.publicationRevision < shared.publicationRevision || (activeDraft && (!latest || (latest.id === activeDraft.id && latest.revision < activeDraft.revision)))) return;
      const editedElsewhere = latest?.id !== activeDraft?.id || latest?.revision !== activeDraft?.revision
        || (!latest && remote.publicationRevision !== shared.publicationRevision);
      const raw = latest?.document ?? remote.publishedDocument ?? data.document;
      const next = raw && data.active ? refreshDraftAvailability(raw,data.candidates) : raw;
      const notes = latest?.instructions ?? remote.publishedInstructions;
      if (dirty && editedElsewhere) {
        const merged = baseline.current && next ? mergeSharedWork(
          {document:baseline.current,instructions:baselineInstructions.current},{document,instructions},{document:next,instructions:notes},
        ) : null;
        if (!merged) { showConflict(); return; }
        baseline.current=next; baselineInstructions.current=notes;
        setDocument(merged.document); setInstructions(merged.instructions); setHistory([]);
        setSelectedPreset(presetFor(merged.document,data.preference)); setMessage(t('Se incorporaron los cambios del otro capitán.'));
      } else if (dirty) {
        const reconciled = data.active ? refreshDraftAvailability(document,data.candidates) : document;
        if (reconciled !== document) { setDocument(reconciled); setAutoAdjusted(Boolean(latest)); }
      } else if (editedElsewhere || !sameWorkValue(document,next)) {
        baseline.current=next; baselineInstructions.current=notes; setInstructions(notes); setDocument(next); setHistory([]);
        setAutoAdjusted(Boolean(latest && next !== raw)); setLayoutChanged(false);
        setSelectedPreset(presetFor(next,data.preference));
      }
      setShared(remote); setIncidents(data.incidents); setActive(data.active); setCandidates(data.candidates);
      setPreference(data.preference); setPlayerColor(data.playerColor); setJerseyColor(data.jerseyColor);
      setGoalkeeperColor(data.goalkeeperColor); setPositionLocked(data.positionLocked);
    }).catch(() => undefined);
  }, [focused,busy,conflict,confirmPublish,confirmReview,dragging,adding,slot,benchPlayer,dirty,activeDraft,shared,document,instructions,readWorkspace,showConflict]);
  useLayoutEffect(() => () => { refreshVersion.current++; }, [refreshInBackground]);
  useCallUpSync(`lineup:${session?.user.id}:${clubId}:${callId}`, clubId, captain && focused && Boolean(document), refreshInBackground);
  useEffect(() => {
    if (!focused) return;
    const timer=setInterval(refreshInBackground,10000);
    return () => clearInterval(timer);
  }, [focused,refreshInBackground]);
  function acceptSavedDraft(remote: SharedLineup) {
    refreshVersion.current++;
    setShared(remote);
    if (!remote.draft) return;
    baseline.current=remote.draft.document; setDocument(remote.draft.document);
    baselineInstructions.current=remote.draft.instructions ?? {}; setInstructions(baselineInstructions.current);
    setDirty(false); setAutoAdjusted(false); setHistory([]); setLayoutChanged(false);
  }
  function requestReload() {
    ratingHistory.reload();
    if (busy) return;
    if (dirty) setConfirmReload(true);
    else void reload();
  }
  async function keepMine() {
    if (writing.current) return;
    writing.current=true; setBusy(true);
    try {
      const [data, remote]=await readWorkspace();
      if (!data.active) { setActive(false); setConfirmKeepMine(false); return; }
      baseline.current=remote.draft?.document ?? remote.publishedDocument ?? data.document;
      baselineInstructions.current=remote.draft?.instructions ?? remote.publishedInstructions;
      setShared(remote); setCandidates(data.candidates); setHistory([]); setDirty(true);
      setConflict(false); setConfirmKeepMine(false);
      setMessage(t('Tus cambios siguen sin guardar. Revísalos antes de reemplazar el borrador.'));
    } catch { setConfirmKeepMine(false); setMessage(t('No se pudo cargar el once.')); }
    finally { writing.current=false; setBusy(false); }
  }
  async function saveDraft(requestReview = false) {
    if (!document || !active || shared?.readOnly || busy || writing.current || conflict) return;
    writing.current=true; refreshVersion.current++; setBusy(true);
    try {
      acceptSavedDraft(await saveSharedLineup(callId,activeDraft,document,instructions,requestReview));
      setConfirmReview(false);
      setMessage(t(requestReview ? 'Revisión solicitada.' : 'Borrador guardado.'));
      if (leaving) leaveGuard.proceed();
    } catch (error) {
      if (isDraftWriteConflict(error)) { leaveGuard.cancel(); showConflict(); }
      else { setConfirmReview(false); setMessage(t('No se pudo guardar el borrador.')); }
    } finally { writing.current=false; setBusy(false); }
  }
  async function vote(approved: boolean) {
    if (!activeDraft || busy || dirty || conflict || writing.current) return;
    writing.current=true; setBusy(true);
    try { setShared(await voteSharedLineup(callId,activeDraft,approved)); }
    catch (error) {
      if (isDraftWriteConflict(error)) showConflict();
      else setMessage(t('No se pudo registrar la valoración.'));
    } finally { writing.current=false; setBusy(false); }
  }
  async function requestPublish() {
    if (busy || writing.current || conflict || !active || shared?.readOnly || !document || !canPublish(document)) return;
    setBusy(true); setPublishError('');
    try {
      const fresh = await listPlayerIncidents(clubId);
      setIncidents(fresh); setPublishIncidents(lineupIncidents(document, fresh, Date.now())); setConfirmPublish(true);
    } catch { setMessage('No se pudieron comprobar las incidencias. Reintenta antes de publicar.'); }
    finally { setBusy(false); }
  }
  async function publishDraft() {
    if (!document || busy || writing.current || conflict || !active || shared?.readOnly || !canPublish(document)) return;
    writing.current=true; refreshVersion.current++;
    setBusy(true); setPublishError('');
    try {
      const latest = await loadLineup(clubId, callId, captain);
      if (!latest.active) { setActive(false); setConfirmPublish(false); return; }
      const updated = refreshDraftAvailability(document, latest.candidates);
      if (updated !== document) {
        setCandidates(latest.candidates); setDocument(updated); setAutoAdjusted(true);
        setConfirmPublish(false); setMessage(t('Han cambiado los votos. Revisa el once antes de publicar.'));
        return;
      }
      let draftToPublish=activeDraft;
      if (!activeDraft || dirty || autoAdjusted) {
        const saved=await saveSharedLineup(callId,activeDraft,document,instructions);
        acceptSavedDraft(saved);
        draftToPublish=saved.draft;
      }
      if (!draftToPublish) return;
      acceptSavedDraft(await publishSharedLineup(callId,draftToPublish,activeIncidents(publishIncidents, Date.now()).map(incident => incident.id)));
      setPublished(true); setConfirmPublish(false); setMessage(t('Once publicado.'));
    } catch (error) {
      if (isDraftWriteConflict(error)) showConflict();
      else if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P0052') {
        try {
          const fresh = await listPlayerIncidents(clubId);
          setIncidents(fresh); setPublishIncidents(lineupIncidents(document, fresh, Date.now()));
          setPublishError('Las incidencias han cambiado. Revísalas y confirma de nuevo la publicación.');
        } catch { setPublishError('No se pudieron comprobar las incidencias. Cierra este aviso y vuelve a intentarlo.'); }
      } else setPublishError('No se pudo publicar el once. Vuelve a intentarlo.');
    } finally { writing.current=false; setBusy(false); }
  }
  async function saveCustomLayout() {
    if (!document) return;
    setBusy(true);
    try {
      setPreference(await saveLineupPreference(clubId, layoutFromLineup(document)));
      setSelectedPreset('custom');
      setLayoutChanged(false);
      setMessage('Posición personalizada guardada para los capitanes del club.');
    } catch { setMessage('No se pudo guardar la posición personalizada.'); }
    finally { setBusy(false); }
  }
  async function deleteCustomLayout() {
    setBusy(true);
    try {
      await deleteLineupPreference(clubId);
      setPreference(null);
      if (selectedPreset === 'custom') setSelectedPreset(null);
      setMessage('Posición personalizada eliminada.');
    } catch { setMessage('No se pudo eliminar la posición personalizada.'); }
    finally { setBusy(false); }
  }
  async function saveColors() {
    const player = normalizeHex(customColor), jersey = normalizeHex(customJerseyColor), goalkeeper = normalizeHex(customGoalkeeperColor);
    if (!player || !jersey || !goalkeeper) { setMessage('Introduce colores hexadecimales válidos, por ejemplo #B4F16C.'); return; }
    if (player === playerColor && jersey === jerseyColor && goalkeeper === goalkeeperColor) { setColorPicker(false); return; }
    setBusy(true);
    try { const result = await setLineupPlayerColors(clubId, player, jersey, goalkeeper); setPlayerColor(result.playerColor); setJerseyColor(result.jerseyColor); setCustomColor(result.playerColor); setCustomJerseyColor(result.jerseyColor);setGoalkeeperColor(result.goalkeeperColor);setCustomGoalkeeperColor(result.goalkeeperColor); setColorPicker(false); setMessage('Colores de los jugadores guardados.'); }
    catch { setMessage('No se pudieron guardar los colores de los jugadores.'); }
    finally { setBusy(false); }
  }
  async function togglePositionLock() {
    setBusy(true);
    try { setPositionLocked(await setLineupPositionLock(clubId, !positionLocked)); }
    catch { setMessage('No se pudo guardar el candado de posiciones.'); }
    finally { setBusy(false); }
  }
  async function shareImage() {
    if (sharing || busy || !document) return;
    setSharing(true); setRenderingPoster(false); setMessage('');
    try {
      const club = await getClubSettings(clubId);
      const currentCrestPath = club.crest_path ?? crestPath;
      let embeddedCrest: string | null = null;
      if (currentCrestPath) {
        const response = await fetch(await getClubCrestUrl(currentCrestPath));
        if (!response.ok) throw new Error('No se pudo cargar el escudo.');
        const blob = await response.blob();
        embeddedCrest = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error('No se pudo preparar el escudo.'));
          reader.readAsDataURL(blob);
        });
      }
      const gate = createPosterReadiness(Boolean(embeddedCrest), 15000, Platform.OS !== 'web');
      posterReadiness.current = gate;
      setPosterAssetLoaded(() => gate.loaded);
      setShareCrestUrl(embeddedCrest); setRenderingPoster(true);
      await gate.ready;
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      await shareLineupImage(shareImageRef);
    }
    catch { setMessage('No se pudo generar la imagen. Inténtalo de nuevo.'); }
    finally { posterReadiness.current?.cancel(); posterReadiness.current = null; setRenderingPoster(false); setSharing(false); }
  }
  function include(ids: string[], added?: Candidate) {
    if (editable && document) {
      const next = addToBench(document, added ? [...candidates, added] : candidates, ids);
      if (next !== document) change(next);
    }
    setAdding(false);
  }
  async function create(input: GuestInput, selectedIds: string[]) {
    const id=unwrap(await requireSupabase().rpc('add_lineup_guest',{p_call_id:callId,p_kind:input.kind,p_name:input.name,p_notes:input.notes,p_phone:input.phone,p_retain:input.retain}));
    const added = { id, name: input.name, active: true, eligible: false, manual: true };
    setCandidates(current=>[...current,added]);include([...selectedIds,id],added);
  }
  return <Screen wide scrollEnabled={!dragging} onRefresh={requestReload} refreshing={busy}>
    {message ? <Body>{message}</Body> : null}
    {shared?.readOnly ? <Body>{t('El editor compartido todavía no está disponible en este servidor.')}</Body> : null}
    {conflict ? <><Body>{t('Otro capitán guardó cambios. Tus cambios siguen aquí.')}</Body>
      <Button secondary label={t('Recargar alineación')} disabled={busy} onPress={requestReload} />
      {dirty ? <Button secondary label={t('Conservar mis cambios')} disabled={busy} onPress={() => setConfirmKeepMine(true)} /> : null}
    </> : null}
    {autoAdjusted && activeDraft ? <Body>{t('El borrador se ajustó a los últimos votos. Revísalo antes de publicar.')}</Body> : null}
    {captain && shared && document ? <Card title={t(hasPublished ? (pendingPublication ? 'Cambios sin publicar' : 'Alineación publicada') : 'Borrador')}>
      {activeDraft?.updatedBy ? <Body>{t('Guardado por {{v0}}', {v0:activeDraft.updatedBy})}</Body> : null}
      {hasPublished && pendingPublication ? <Body>{t('Los jugadores siguen viendo el último once publicado.')}</Body> : null}
      {activeDraft?.submittedAt && (!hasPublished || pendingPublication) ? <><Body>{t('Revisión solicitada.')}</Body>
        <View style={{flexDirection:'row',gap:8}}>
          <Button secondary={activeDraft.myVote !== true} label={`👍 ${activeDraft.upVotes}`} disabled={!editable || dirty} onPress={() => void vote(true)} />
          <Button secondary={activeDraft.myVote !== false} label={`👎 ${activeDraft.downVotes}`} disabled={!editable || dirty} onPress={() => void vote(false)} />
        </View></> : null}
    </Card> : null}
    {busy ? <Body>Cargando…</Body> : null}
    {document ? <>
      {captain ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
        {formationPresets.map(({ id, label }) => <PresetChip key={id} label={label} selected={selectedPreset === id} disabled={!editable} onPress={() => { change(applyPreset(document, id)); setSelectedPreset(id); setLayoutChanged(false); }} />)}
        {preference ? <><PresetChip label="Personalizada" selected={selectedPreset === 'custom'} disabled={!editable} onPress={() => { change(applyLayout(document, preference)); setSelectedPreset('custom'); setLayoutChanged(false); }} /><IconButton icon="trash" label="Eliminar posición personalizada" danger disabled={!editable} onPress={() => void deleteCustomLayout()} /></> : null}
        <IconButton icon="save" label="Guardar posición personalizada" disabled={!editable || !layoutChanged} onPress={() => void saveCustomLayout()} />
        <IconButton icon="undo" label="Deshacer último cambio" disabled={!editable || history.length === 0 || dragging} onPress={undo} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Configurar colores de jugadores" disabled={!editable} onPress={() => { setCustomColor(playerColor); setCustomJerseyColor(jerseyColor); setCustomGoalkeeperColor(goalkeeperColor); setEditingColor('shirt'); setColorPicker(true); }} style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: playerColor, borderWidth: 3, borderColor: jerseyColor, opacity: editable ? 1 : 0.45 }} />
          <IconButton icon={showRatings ? 'star-check' : 'star-x'} muted={!showRatings} label={t(showRatings ? 'Ocultar valoraciones' : 'Mostrar valoraciones')} onPress={() => setShowRatings(current => !current)} />
        </View>
      </View> : null}
      <View testID="lineup-workspace" style={{ flexDirection: tablet ? 'row' : 'column', alignItems: 'stretch', gap: 20 }}>
      <View ref={shareImageRef} collapsable={false} style={[tablet ? { flex: 1, minWidth: 0 } : undefined, renderingPoster ? { backgroundColor: '#0B1210', alignSelf: 'flex-start', ...(tablet ? {} : { width: '100%' }) } : undefined]}>
        {renderingPoster ? <LineupShareCard onAssetLoad={posterAssetLoaded} clubName={clubName} crestUrl={shareCrestUrl} lineup={document} candidates={candidates} shirtColor={playerColor} numberColor={jerseyColor} goalkeeperColor={goalkeeperColor} /> : <LineupPitch historicalRatings={historicalRatings} incidentPlayerIds={incidentPlayerIds} goalkeeperColor={goalkeeperColor} playerColor={playerColor} jerseyColor={jerseyColor} positionLocked={positionLocked} onTogglePositionLock={editable ? () => void togglePositionLock() : undefined} lineup={document} candidates={candidates} editable={editable} onDragStart={beginDrag} onChange={next => { change(next, false); setSelectedPreset(null); setLayoutChanged(true); }} onDragging={setDragging} onSelect={s => setSlot(s.id)} />}
      </View>
      <View testID="lineup-controls" style={{ gap: 20, ...(tablet ? { width: 280 } : {}) }}>
      <LineupInstructionsButton callId={callId} captain={captain} />
      {captain && selectedIncidents.length ? <Button secondary label="Consultar incidencias de jugadores" onPress={() => setShowIncidents(true)} /> : null}
      {captain ? <Button secondary label="Histórico de incidencias" onPress={() => router.push('/incident-history')} /> : null}
      <Card title="Banquillo">
        <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{gap:4,paddingVertical:8}} accessibilityLabel="Jugadores del banquillo">
          {document.bench.map(id => <Pressable accessibilityRole="button" accessibilityLabel={`Gestionar ${candidates.find(p => p.id === id)?.name ?? 'jugador'} en el banquillo`} disabled={!editable} key={id} onPress={() => setBenchPlayer(id)}><PlayerToken averageScore={historicalScore(id)} compact warning={incidentPlayerIds.has(id)} color={playerColor} jerseyColor={jerseyColor} player={candidates.find(p => p.id === id)} /></Pressable>)}
          {captain ? <Pressable accessibilityRole="button" accessibilityLabel="Añadir al banquillo" disabled={!editable} onPress={()=>setAdding(true)} style={{opacity:editable?1:0.45}}><PlayerToken compact /></Pressable> : null}
        </ScrollView>
      </Card>
      {captain ? <><Button label={t('Guardar borrador')} disabled={!editable || Boolean(activeDraft && !dirty && !autoAdjusted) || Boolean(hasPublished && !pendingPublication && !dirty)} onPress={() => void saveDraft()} />
        {captainCount > 1 ? <Button secondary label={t('Pedir revisión')} disabled={!canSend || Boolean(activeDraft?.submittedAt && !dirty && !autoAdjusted)} onPress={() => setConfirmReview(true)} /> : null}
        <Button label={t('Publicar alineación')} disabled={!editable || !canPublish(document) || Boolean(hasPublished && !pendingPublication)} onPress={() => void requestPublish()} />
        {!published ? <Button secondary label={sharing ? 'Generando imagen…' : 'Generar imagen'} disabled={sharing || busy} onPress={() => void shareImage()} /> : null}
        {!canPublish(document) ? <Body>{t('Completa las once posiciones para publicar.')}</Body> : null}
        {dirty ? <Body>{t('Tienes cambios sin guardar.')}</Body> : null}</> : null}
      </View>
      </View>
    </> : !busy ? <Body>El capitán todavía está preparando el 11.</Body> : null}
    {adding && document ? <AddLineupPlayer incidentPlayerIds={incidentPlayerIds} playerColor={playerColor} jerseyColor={jerseyColor} candidates={manualBenchCandidates(document,candidates)} select={include} create={create} close={()=>setAdding(false)} /> : null}
    <Modal transparent visible={slot !== null && instructionTarget === null} onRequestClose={() => setSlot(null)}>
      <View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,0.75)' }}><ScrollView style={{ maxHeight: '80%' }}><Card title="Cambiar jugador">
        {document && slot !== null ? <>
          {document.slots.find(s=>s.id===slot)?.playerId ? <Button label="Mandar al banquillo" disabled={!editable} onPress={() => { change(sendToBench(document, slot)); setSlot(null); }} />:null}
          {(() => { const id = document.slots.find(item => item.id === slot)?.playerId; const player = candidates.find(item => item.id === id); return id && player?.category ? <Button secondary label={t(instructions[id] ? 'Editar indicaciones' : 'Añadir indicaciones')} disabled={!editable} onPress={() => { setInstructionTarget(id); setInstructionText(instructions[id] ?? ''); }} /> : null; })()}
          <Body>Banquillo</Body>
          <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{ gap: 4, paddingVertical: 8 }} accessibilityLabel="Elegir jugador del banquillo">
            {document.bench.map(id => <Pressable accessibilityRole="button" accessibilityLabel={`Elegir ${candidates.find(p => p.id === id)?.name ?? 'jugador'}`} disabled={!editable} key={id} onPress={() => { change(assignPlayer(document, slot, id)); setSlot(null); }}><PlayerToken averageScore={historicalScore(id)} compact warning={incidentPlayerIds.has(id)} color={playerColor} jerseyColor={jerseyColor} player={candidates.find(p => p.id === id)} /></Pressable>)}
          </ScrollView>
          {document.slots.some(s => s.id !== slot && s.playerId) ? <><Body>Campo</Body><ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{ gap: 4, paddingVertical: 8 }} accessibilityLabel="Intercambiar con jugador del campo">
            {document.slots.filter(s => s.id !== slot && s.playerId).map(s => { const player = candidates.find(p => p.id === s.playerId); return <Pressable accessibilityRole="button" accessibilityLabel={`Intercambiar con ${player?.name ?? 'jugador'}`} disabled={!editable} key={s.id} onPress={() => { if (s.playerId) { change(assignPlayer(document, slot, s.playerId)); setSlot(null); } }}><PlayerToken averageScore={historicalScore(player?.id)} compact warning={Boolean(player && incidentPlayerIds.has(player.id))} color={playerColor} jerseyColor={jerseyColor} player={player} /></Pressable>; })}
          </ScrollView></> : null}
          <Body>{t('Sugerencias')}</Body>
          {experience.isLoading ? <Body>{t('Consultando posiciones anteriores…')}</Body> : null}
          {experience.error ? <><Body>{t('No se pudo consultar el histórico. Se muestran las coincidencias de plantilla.')}</Body><Button secondary label={t('Reintentar')} onPress={experience.reload} /></> : null}
          {!experience.isLoading && !suggestions.length ? <Body>{t('No hay sugerencias para esta posición entre los jugadores del campo y el banquillo.')}</Body> : null}
          <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{ gap: 12, paddingVertical: 8 }} accessibilityLabel={t('Jugadores sugeridos')}>
            {suggestions.map(({ player, rosterMatch, appearances }) => <Pressable key={player.id} accessibilityRole="button" accessibilityLabel={t('Elegir {{v0}}', { v0: player.name })} disabled={!editable} onPress={() => { change(assignPlayer(document, slot, player.id)); setSlot(null); }} style={{ width: 120, alignItems: 'center', gap: 4 }}>
              <PlayerToken averageScore={historicalScore(player.id)} compact warning={incidentPlayerIds.has(player.id)} color={playerColor} jerseyColor={jerseyColor} player={player} />
              {rosterMatch ? <Text style={{ color: colors.muted, textAlign: 'center', fontSize: 12 }}>{t('Posición de plantilla')}</Text> : null}
              {appearances > 0 ? <Text style={{ color: colors.muted, textAlign: 'center', fontSize: 12 }}>{t(appearances === 1 ? 'Ya jugó aquí · 1 convocatoria' : 'Ya jugó aquí · {{v0}} convocatorias', { v0: appearances })}</Text> : null}
            </Pressable>)}
          </ScrollView>
        </> : null}
        <Button label="Cerrar" onPress={() => setSlot(null)} />
      </Card></ScrollView></View>
    </Modal>
    <Modal transparent visible={instructionTarget !== null} onRequestClose={() => setInstructionTarget(null)}>
      <View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,0.75)' }}><ScrollView style={{ maxHeight: '80%' }}><Card title={t('Indicaciones para {{v0}}', { v0: candidates.find(player => player.id === instructionTarget)?.name ?? '' })}>
        <Body>{t('El jugador recibirá estas indicaciones al publicar el once. Solo él y los capitanes podrán consultarlas.')}</Body>
        <Body>{t('El aviso solo se enviará si el jugador tiene una cuenta vinculada al club y las notificaciones activadas.')}</Body>
        <Field label={t('Indicaciones')} multiline maxLength={1000} style={{ minHeight: 140 }} value={instructionText} onChangeText={setInstructionText} />
        <Body>{t('Deja el texto vacío para quitar la indicación del borrador.')}</Body>
        <Button label={t('Guardar indicaciones')} disabled={!editable} onPress={() => {
          if (!instructionTarget) return;
          const text = instructionText.trim();
          if ((instructions[instructionTarget] ?? '') !== text) {
            refreshVersion.current++;
            setInstructions(current => { const next = { ...current }; if (text) next[instructionTarget] = text; else delete next[instructionTarget]; return next; });
            setDirty(true);
          }
          setInstructionTarget(null); setSlot(null);
        }} />
        <Button secondary label={t('Cancelar')} onPress={() => setInstructionTarget(null)} />
      </Card></ScrollView></View>
    </Modal>
    <Modal transparent visible={benchPlayer !== null} onRequestClose={() => setBenchPlayer(null)}>
      <View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,0.75)' }}><Card title="Jugador en el banquillo">
        {benchPlayer ? <View style={{ alignItems: 'center', paddingVertical: 8 }}><PlayerToken averageScore={historicalScore(benchPlayer)} warning={incidentPlayerIds.has(benchPlayer)} color={playerColor} jerseyColor={jerseyColor} player={candidates.find(p => p.id === benchPlayer)} /></View> : null}
        <Button label="Quitar del banquillo" disabled={!editable} onPress={() => { if (document && benchPlayer) change(removeFromBench(document, benchPlayer)); setBenchPlayer(null); }} />
        <Button secondary label="Cerrar" onPress={() => setBenchPlayer(null)} />
      </Card></View>
    </Modal>
    <Modal transparent visible={colorPicker} onRequestClose={() => setColorPicker(false)}>
      <View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,0.75)' }}><Card title="Color personalizado">
        <Body>Selecciona primero el color que quieres editar y elígelo visualmente.</Body>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Pressable accessibilityRole="button" accessibilityState={{ selected: editingColor === 'shirt' }} onPress={() => setEditingColor('shirt')} style={{ flex: 1, minHeight: 48, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 12, borderWidth: 2, borderColor: editingColor === 'shirt' ? colors.primary : colors.border, backgroundColor: customColor }}><Text style={{ color: customJerseyColor, fontWeight: '800', textAlign: 'center' }}>Camiseta</Text></Pressable>
          <Pressable accessibilityRole="button" accessibilityState={{ selected: editingColor === 'jersey' }} onPress={() => setEditingColor('jersey')} style={{ flex: 1, minHeight: 48, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 12, borderWidth: 2, borderColor: editingColor === 'jersey' ? colors.primary : colors.border, backgroundColor: customJerseyColor }}><Text style={{ color: customColor, fontWeight: '800', textAlign: 'center' }}>Dorsales</Text></Pressable>
          <Pressable accessibilityRole="button" accessibilityState={{ selected: editingColor === 'goalkeeper' }} onPress={() => setEditingColor('goalkeeper')} style={{ flex: 1, minHeight: 48, justifyContent: 'center', paddingHorizontal: 10, borderRadius: 12, borderWidth: 2, borderColor: editingColor === 'goalkeeper' ? colors.primary : colors.border, backgroundColor: customGoalkeeperColor }}><Text style={{ color: goalkeeperNumberColor(customGoalkeeperColor), fontWeight: '800', textAlign: 'center' }}>Portero</Text></Pressable>
        </View>
        <ColorPicker key={editingColor} value={editingColor === 'shirt' ? customColor : editingColor === 'goalkeeper' ? customGoalkeeperColor : customJerseyColor} onChangeJS={result => { if (editingColor === 'shirt') setCustomColor(result.hex); else if (editingColor === 'goalkeeper') setCustomGoalkeeperColor(result.hex); else setCustomJerseyColor(result.hex); }} style={{ gap: 12 }} sliderThickness={22} thumbSize={24} thumbColor={colors.text}>
          <Panel1 style={{ height: 190, borderRadius: 14 }} />
          <HueSlider style={{ borderRadius: 12 }} />
          <Preview hideInitialColor style={{ borderRadius: 12 }} />
        </ColorPicker>
        <Field label="Color de la camiseta" value={customColor} onChangeText={setCustomColor} autoCapitalize="characters" maxLength={7} editable={!busy} />
        <Field label="Color de dorsales" value={customJerseyColor} onChangeText={setCustomJerseyColor} autoCapitalize="characters" maxLength={7} editable={!busy} />
        <Field label="Color del portero" value={customGoalkeeperColor} onChangeText={setCustomGoalkeeperColor} autoCapitalize="characters" maxLength={7} editable={!busy} />
        <Button label="Aplicar colores" disabled={busy || !normalizeHex(customColor) || !normalizeHex(customJerseyColor) || !normalizeHex(customGoalkeeperColor)} onPress={() => void saveColors()} />
        <Button secondary label="Cerrar" onPress={() => setColorPicker(false)} />
      </Card></View>
    </Modal>
    <ConfirmDialog visible={confirmReview} title={t('¿Pedir revisión?')} dialogName={t('¿Pedir revisión?')}
      description={t('Se guardará el borrador compartido y se avisará a los demás capitanes. Los jugadores no recibirán un aviso.')}
      confirmLabel={t('Pedir revisión')} busy={busy} onCancel={() => setConfirmReview(false)} onConfirm={() => { void saveDraft(true); }} />
    <ConfirmDialog visible={leaving} title={t('Tienes cambios sin guardar')} description={t('Guarda los cambios como borrador antes de salir o descártalos.')}
      confirmLabel={t('Guardar borrador y salir')} busy={busy} disabled={conflict} onCancel={() => leaveGuard.cancel()} onConfirm={() => { void saveDraft(); }}>
      <Button secondary label={t('Salir sin guardar')} disabled={busy} onPress={discardAndLeave} />
    </ConfirmDialog>
    {captain && showIncidents ? <LineupIncidentsModal incidents={selectedIncidents} onDeleted={id => { setIncidents(current => current.filter(incident => incident.id !== id)); setPublishIncidents(current => current.filter(incident => incident.id !== id)); }} close={() => setShowIncidents(false)} /> : null}
    <ConfirmDialog visible={confirmPublish && !showIncidents} title={t('Publicar alineación')} description={currentPublishIncidents.length ? t('Vas a publicar una alineación con jugadores que tienen incidencias.') : t(hasPublished ? 'Los jugadores verán este once en lugar del anterior.' : 'Los jugadores verán esta alineación como el once oficial.')} confirmLabel={t('Publicar alineación')} busy={busy} disabled={!document || !canPublish(document) || conflict || !active} onCancel={() => setConfirmPublish(false)} onConfirm={() => void publishDraft()}>
      {currentPublishIncidents.length ? <Button secondary label="Consultar incidencias de jugadores" disabled={busy} onPress={() => setShowIncidents(true)} /> : null}
      {publishError ? <Body>{t(publishError)}</Body> : null}
    </ConfirmDialog>
    <ConfirmDialog visible={confirmReload} title={t('Recargar alineación')} description={t('Si recargas, se perderán los cambios sin guardar.')} confirmLabel={t('Descartar y recargar')} onCancel={() => setConfirmReload(false)} onConfirm={() => { setConfirmReload(false); void reload(); }} />
    <ConfirmDialog visible={confirmKeepMine} title={t('¿Conservar tus cambios?')} description={t('Si vuelves a guardar tu versión, reemplazarás el borrador que guardó el otro capitán. El once publicado no cambiará.')}
      confirmLabel={t('Conservar mis cambios')} busy={busy} onCancel={() => setConfirmKeepMine(false)} onConfirm={() => { void keepMine(); }} />
    <Modal transparent visible={published} onRequestClose={() => setPublished(false)}><View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,0.75)' }}><Card title="🎉 Once publicado"><Body>La alineación ya es oficial para el equipo.</Body><Button label={sharing ? 'Generando imagen…' : 'Generar imagen'} disabled={sharing} onPress={() => void shareImage()} /><Button secondary label="Cerrar" onPress={() => setPublished(false)} /></Card></View></Modal>
  </Screen>;
}

function normalizeHex(value: string) {
  const color = value.trim().startsWith('#') ? value.trim() : `#${value.trim()}`;
  return /^#[0-9A-Fa-f]{6}$/.test(color) ? color.toUpperCase() : null;
}

function PresetChip({ label, selected, disabled, onPress }: { label: string; selected: boolean; disabled: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected, disabled }} disabled={disabled} onPress={onPress} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: selected ? colors.primary : colors.border, backgroundColor: selected ? colors.primary : colors.surface, opacity: disabled ? 0.45 : 1 }}>
    <Text style={{ color: selected ? colors.background : colors.text, fontWeight: '700' }}>{label}</Text>
  </Pressable>;
}

function presetFor(document: Lineup | null, preference: LineupLayout | null): SelectedPreset {
  if (!document) return null;
  if (preference && document.formation === preference.formation && document.slots.every(slot => preference.slots.some(saved => saved.id === slot.id && saved.x === slot.x && saved.y === slot.y))) return 'custom';
  return formationPresets.find(({ id }) => preset(id).every(point => document.slots.some(slot => slot.id === point.id && Math.abs(slot.x - point.x) < 0.001 && Math.abs(slot.y - point.y) < 0.001)))?.id ?? null;
}

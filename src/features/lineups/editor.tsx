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
import { AppState, Platform, Modal, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { PlayerToken } from './player-token';
import { Body, Button, Card, Field, Screen } from '@/components/ui';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { IconButton } from '@/components/icon-button';
import { colors } from '@/theme';
import ColorPicker, { HueSlider, Panel1, Preview } from 'reanimated-color-picker';
import { LineupShareCard } from './share-card';
import { createPosterReadiness, type PosterAsset } from './poster-readiness';
import { getClubCrestUrl } from '@/features/clubs/crest';
import { getClubSettings } from '@/features/clubs/service';
import { LineupPitch } from './pitch';
import { AddLineupPlayer, type GuestInput } from './add-player';
import { shareLineupImage } from './share-image';
import { requireSupabase } from '@/lib/supabase';
import { unwrap } from '@/lib/backend-result';
import { autosaveLineupWorkspace, deleteLineupPreference, editLineupWorkspace, loadLineup, publishLineupWorkspace, readLineupWorkspace, releaseLineupWorkspace, saveLineupPreference, setLineupPlayerColors, setLineupPositionLock, voteLineupWorkspace, type EditLease, type LineupWorkspace } from './service';
import { addToBench, manualBenchCandidates, applyLayout, applyPreset, assignPlayer, canPublish, layoutFromLineup, preset, refreshDraftAvailability, removeFromBench, sendToBench, type Candidate, type Preset, type Lineup, type LineupLayout } from './model';

import { samePublishedWork, sameWorkValue } from './shared-state';

type SelectedPreset = Preset | 'custom' | null;
const formationPresets: { id: Preset; label: string }[] = [
  { id: '4-3-3', label: '4-3-3' }, { id: '4-4-2', label: '4-4-2' },
  { id: '4-4-2-diamond', label: '4-4-2 · Rombo' }, { id: '4-2-3-1', label: '4-2-3-1' },
  { id: '3-5-2', label: '3-5-2' }, { id: '3-5-2-one-pivot', label: '3-5-2 · 1 pivote' },
  { id: '3-5-2-two-pivots', label: '3-5-2 · 2 pivotes' },
];
const historyLimit = 50;

function codeOf(error: unknown) {
  return typeof error === 'object' && error !== null && 'code' in error ? error.code : null;
}

export function LineupEditor({ clubId, clubName, crestPath, callId, captain, initialDraftId }: { clubId: string; clubName: string; crestPath?: string | null | undefined; callId: string; captain: boolean; initialDraftId?: string }) {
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
  const focusGeneration=useRef(0);
  const screenFocused=useRef(false);
  const autoEditAttempted=useRef(false);
  const releasingOnBlur=useRef<Promise<unknown>|null>(null);
  const [autoAdjusted,setAutoAdjusted]=useState(false);
  const [dragging,setDragging]=useState(false);
  const [layoutChanged,setLayoutChanged]=useState(false);
  const [positionLocked,setPositionLocked]=useState(false);
  const [dirty,setDirty]=useState(false);
  const [confirmReload,setConfirmReload]=useState(false);
  const [sharing,setSharing]=useState(false);
  const [renderingPoster,setRenderingPoster]=useState(false);
  const [posterAssetLoaded,setPosterAssetLoaded]=useState<(asset: PosterAsset) => void>(() => () => undefined);
  const posterReadiness=useRef<ReturnType<typeof createPosterReadiness> | null>(null);
  useEffect(() => () => posterReadiness.current?.cancel(), []);
  const [shared,setShared]=useState<LineupWorkspace | null>(null);
  const remoteRef=useRef<LineupWorkspace | null>(null);
  const [draftId,setDraftId]=useState<string | null>(initialDraftId ?? null);
  const selectedRef=useRef<string | null>(initialDraftId ?? null);
  const [lease,setLease]=useState<EditLease | null>(null);
  const leaseRef=useRef<EditLease | null>(null);
  const [locked,setLocked]=useState(false);
  const [saving,setSaving]=useState(false);
  const [saveError,setSaveError]=useState(false);
  const pendingWrite=useRef<Promise<boolean> | null>(null);
  const working=useRef(false);
  const renewing=useRef(false);
  const lastEdit=useRef(0);
  const mounted=useRef(true);
  const reviewedPublication=useRef(0);
  const [confirmPublish,setConfirmPublish]=useState(false);
  const [published,setPublished]=useState(false);
  const [colorPicker,setColorPicker]=useState(false);
  const [editingColor,setEditingColor]=useState<'shirt' | 'jersey' | 'goalkeeper'>('shirt');
  const [customColor,setCustomColor]=useState('#B4F16C');
  const [customJerseyColor,setCustomJerseyColor]=useState('#0B1210');
  const shareImageRef = useRef<View>(null);
  const [shareCrestUrl, setShareCrestUrl] = useState<string | null>(null);
  const editable=captain && active && !shared?.readOnly && !busy && !sharing && !locked && lease?.id===draftId;
  useFocusEffect(useCallback(() => {
    leaveGuard.setHandler(() => captain && dirty);
    const beforeUnload = (event: BeforeUnloadEvent) => { if (dirty) { event.preventDefault(); event.returnValue = ''; } };
    if (Platform.OS === 'web') window.addEventListener('beforeunload', beforeUnload);
    return () => {
      leaveGuard.setHandler(null);
      if (Platform.OS === 'web') window.removeEventListener('beforeunload', beforeUnload);
    };
  }, [leaveGuard, captain, dirty]));
  const change = useCallback((next: Lineup, remember = true) => {
    lastEdit.current=Date.now();
    refreshVersion.current++;
    if (remember && document) setHistory(current => [...current, document].slice(-historyLimit));
    setDocument(next);
    setDirty(true);
  }, [document, setDirty]);
  function beginDrag() {
    if (document) setHistory(current => [...current, document].slice(-historyLimit));
  }
  function undo() {
    const previous = history.at(-1);
    if (!previous) return;
    lastEdit.current=Date.now();
    refreshVersion.current++;
    setDocument(active ? refreshDraftAvailability(previous, candidates) : previous);
    setHistory(current => current.slice(0, -1));
    setDirty(true);
    setSelectedPreset(null);
    setLayoutChanged(true);
  }
  const activeDraft=shared?.drafts.find(row=>row.id===draftId) ?? null;
  const hasPublished=Boolean(shared?.publishedDocument);
  const pendingPublication=Boolean(document && shared?.publishedDocument &&
    !samePublishedWork({document,instructions}, {document:shared.publishedDocument,instructions:shared.publishedInstructions}));
  const local=useRef({document,instructions,dirty});
  useLayoutEffect(()=>{local.current={document,instructions,dirty};},[document,instructions,dirty]);

  const applyRemote=useCallback((remote:LineupWorkspace)=>{
    const current=remoteRef.current;
    const drafts=remote.drafts.map(row=>{
      const previous=current?.drafts.find(old=>old.id===row.id);
      return previous && previous.revision>row.revision ? previous : row;
    });
    const merged=current && remote.publicationRevision<current.publicationRevision
      ? {...current,drafts} : {...remote,drafts};
    remoteRef.current=merged;
    setShared(merged);
  },[]);
  const setEditing=useCallback((next:EditLease|null)=>{
    leaseRef.current=next;
    setLease(next);
  },[]);
  const applyDocument=useCallback((raw:Lineup|null, notes:Record<string,string>, data:Awaited<ReturnType<typeof loadLineup>>, savedDraft:boolean)=>{
    const next=raw && data.active ? refreshDraftAvailability(raw,data.candidates) : raw;
    baseline.current=next; baselineInstructions.current=notes;
    setDocument(next); setInstructions(notes); setDirty(false); setAutoAdjusted(Boolean(savedDraft && next!==raw));
    setHistory([]); setLayoutChanged(false); setSelectedPreset(presetFor(next,data.preference));
  },[setDirty]);
  const readWorkspace=useCallback(()=>Promise.all([loadLineup(clubId,callId,captain),readLineupWorkspace(callId)]),[clubId,callId,captain]);
  const syncData=useCallback((data:Awaited<ReturnType<typeof loadLineup>>)=>{
    setActive(data.active); setCandidates(data.candidates); setIncidents(data.incidents); setPreference(data.preference);
    setPlayerColor(data.playerColor); setJerseyColor(data.jerseyColor); setGoalkeeperColor(data.goalkeeperColor); setPositionLocked(data.positionLocked);
  },[setIncidents]);

  const reload=useCallback(async()=>{
    refreshVersion.current++;
    const version=++reloadVersion.current;
    setBusy(true);
    try {
      const [data,remote]=await readWorkspace();
      if (version!==reloadVersion.current) return;
      const chosen=remote.drafts.find(row=>row.id===selectedRef.current)
        ?? remote.drafts.find(row=>row.id===remote.publishedDraftId) ?? remote.drafts[0] ?? null;
      selectedRef.current=chosen?.id ?? null; setDraftId(selectedRef.current);
      syncData(data); applyRemote(remote);
      applyDocument(chosen?.document ?? remote.publishedDocument ?? data.document,
        chosen?.instructions ?? remote.publishedInstructions,data,Boolean(chosen));
      setMessage(''); setSaveError(false); setLocked(false);
    } catch { if(version===reloadVersion.current) setMessage(t('No se pudo cargar el once.')); }
    finally { if(version===reloadVersion.current) setBusy(false); }
  },[readWorkspace,syncData,applyRemote,applyDocument]);
  useFocusEffect(useCallback(()=>{
    const generation=++focusGeneration.current;
    screenFocused.current=true;autoEditAttempted.current=false;
    setFocused(true);
    // On re-entry refresh the server before attempting a lock. In a retained
    // navigation screen the prior document may still show our released editor.
    if(!local.current.dirty && !pendingWrite.current){
      setBusy(true);
      void (releasingOnBlur.current??Promise.resolve()).then(()=>{
        if(screenFocused.current&&generation===focusGeneration.current)return reload();
      });
    }
    return()=>{
      focusGeneration.current++;screenFocused.current=false;setFocused(false);
      reloadVersion.current++;refreshVersion.current++;
      const current=leaseRef.current;
      if(current&&!pendingWrite.current){
        setEditing(null);
        const release=releaseLineupWorkspace(current).catch(()=>undefined);
        releasingOnBlur.current=release;
        void release.finally(()=>{if(releasingOnBlur.current===release)releasingOnBlur.current=null;});
      }
    };
  },[reload,setEditing]));

  const refreshInBackground=useCallback(()=>{
    if (!focused || busy || saving || working.current || !document || !shared || dragging || confirmPublish) return;
    const version=++refreshVersion.current, id=selectedRef.current;
    void readWorkspace().then(([data,remote])=>{
      if(version!==refreshVersion.current || id!==selectedRef.current || working.current) return;
      const current=remoteRef.current, before=current?.drafts.find(row=>row.id===id), next=remote.drafts.find(row=>row.id===id);
      if (remote.publicationRevision < (current?.publicationRevision ?? 0)
          || (before && next && next.revision<before.revision)) return;
      applyRemote(remote); syncData(data);
      if(!data.active && leaseRef.current){const old=leaseRef.current;setEditing(null);void releaseLineupWorkspace(old).catch(()=>undefined);}
      if(adding || slot!==null || benchPlayer!==null) return;
      if(local.current.dirty || leaseRef.current) {
        if(data.active && document && !local.current.dirty) {
          const adjusted=refreshDraftAvailability(document,data.candidates);
          if(adjusted!==document){setDocument(adjusted);setAutoAdjusted(true);setDirty(true);}
        }
        return;
      }
      const chosen=next ?? (id===null ? remote.drafts[0] : undefined);
      if(chosen && chosen.id!==id){selectedRef.current=chosen.id;setDraftId(chosen.id);}
      const raw=chosen?.document ?? remote.publishedDocument ?? data.document;
      const adjusted=raw && data.active ? refreshDraftAvailability(raw,data.candidates) : raw;
      if(!sameWorkValue(document,adjusted) || !sameWorkValue(instructions,chosen?.instructions ?? remote.publishedInstructions)) {
        applyDocument(raw,chosen?.instructions ?? remote.publishedInstructions,data,Boolean(chosen));
      }
      if(!chosen?.editorName) setLocked(false);
    }).catch(()=>undefined);
  },[focused,busy,saving,dragging,adding,slot,benchPlayer,confirmPublish,document,shared,instructions,readWorkspace,applyRemote,applyDocument,syncData,setEditing,setDirty]);
  useLayoutEffect(()=>()=>{refreshVersion.current++;},[refreshInBackground]);
  useCallUpSync(`lineup:${session?.user.id}:${clubId}:${callId}`,clubId,captain && focused && Boolean(document),refreshInBackground);
  useEffect(()=>{
    if(!focused) return;
    const timer=setInterval(refreshInBackground,5000);
    return()=>clearInterval(timer);
  },[focused,refreshInBackground]);

  const loseLease=useCallback(()=>{
    setEditing(null); setLocked(true); setConfirmPublish(false); setInstructionTarget(null); setSlot(null); setAdding(false); setBenchPlayer(null);
  },[setEditing,setConfirmPublish,setBenchPlayer]);
  useEffect(()=>{
    if(!focused || !lease) return;
    const timer=setInterval(()=>{
      if(working.current || renewing.current || pendingWrite.current || AppState.currentState!=='active' ||
        (Platform.OS==='web' && globalThis.document?.visibilityState==='hidden')) return;
      const current=leaseRef.current;
      if(!current) return;
      if (!local.current.dirty && Date.now()-lastEdit.current>=120000) {
        setEditing(null);
        void releaseLineupWorkspace(current).catch(()=>undefined);
        return;
      }
      renewing.current=true;
      void editLineupWorkspace(callId,current.id,current).then(result=>{
        if(!mounted.current || leaseRef.current?.token!==current.token) {
          if(result.token!==current.token) void releaseLineupWorkspace(result).catch(()=>undefined);
          return;
        }
        if(result.token!==current.token) setEditing({id:result.id,token:result.token});
      }).catch(e=>{if(leaseRef.current?.token===current.token && (codeOf(e)==='P0066'||codeOf(e)==='42501')) loseLease();})
      .finally(()=>{renewing.current=false;});
    },18000);
    return()=>clearInterval(timer);
  },[callId,focused,lease,loseLease,setEditing]);
  useEffect(()=>{
    mounted.current=true;
    return()=>{
      mounted.current=false;
      const current=leaseRef.current;leaseRef.current=null;
      if(current) void (pendingWrite.current ?? Promise.resolve()).finally(()=>releaseLineupWorkspace(current)).catch(()=>undefined);
    };
  },[]);

  const persist=useCallback(()=>{
    if(pendingWrite.current) return pendingWrite.current;
    const current=leaseRef.current, draft=remoteRef.current?.drafts.find(row=>row.id===current?.id);
    const snapshot=local.current;
    if(!snapshot.dirty) return Promise.resolve(true);
    if(!draft || !current || !snapshot.document) return Promise.resolve(false);
    refreshVersion.current++;setSaving(true);setSaveError(false);
    const op=autosaveLineupWorkspace(callId,current,draft.revision,snapshot.document,snapshot.instructions).then(remote=>{
      if(!mounted.current || leaseRef.current?.token!==current.token) return false;
      const saved=remote.drafts.find(row=>row.id===current.id);
      if(!saved) throw Error('Missing autosave receipt');
      applyRemote(remote);
      baseline.current=saved.document; baselineInstructions.current=saved.instructions ?? {};
      if(local.current.document===snapshot.document && local.current.instructions===snapshot.instructions) {
        local.current={document:saved.document,instructions:baselineInstructions.current,dirty:false};
        setDirty(false); setDocument(saved.document); setInstructions(baselineInstructions.current); setAutoAdjusted(false);
      }
      return true;
    }).catch(e=>{
      if(!mounted.current) return false;
      if(codeOf(e)==='P0066' || codeOf(e)==='40001') loseLease();
      setSaveError(true);
      return false;
    }).finally(()=>{pendingWrite.current=null;if(mounted.current)setSaving(false);});
    pendingWrite.current=op;
    return op;
  },[callId,applyRemote,loseLease,setDirty]);
  useEffect(()=>{
    if(!dirty || !lease || saveError || saving || dragging || busy) return;
    const timer=setTimeout(()=>void persist(),220);
    return()=>clearTimeout(timer);
  },[dirty,document,instructions,lease,saveError,saving,dragging,busy,persist]);
  useEffect(()=>{
    if(leaving && !dirty && !saving) leaveGuard.proceed();
  },[leaving,dirty,saving,leaveGuard]);
  const flush=useCallback(async()=>{
    // Defer switching until the acknowledged snapshot includes every local edit.
    while(local.current.dirty || pendingWrite.current) {
      if(!await persist()) return false;
    }
    return true;
  },[persist]);
  const endEditing=useCallback(async()=>{
    const current=leaseRef.current;
    if(!current) return;
    setEditing(null);
    await releaseLineupWorkspace(current).catch(()=>undefined);
  },[setEditing]);
  async function selectDraft(id:string) {
    if(id===selectedRef.current || working.current || busy) return;
    working.current=true;setBusy(true);
    try {
      if(local.current.dirty && !await flush()) return;
      await endEditing();
      selectedRef.current=id;setDraftId(id);
      await reload();
    } finally {working.current=false;setBusy(false);}
  }
  const startEditing=useCallback(async(fork=false)=>{
    if(!captain || !screenFocused.current || !document || !active || shared?.readOnly || working.current || busy) return;
    autoEditAttempted.current=true;
    const generation=focusGeneration.current;
    const stillHere=()=>mounted.current&&screenFocused.current&&focusGeneration.current===generation;
    working.current=true;setBusy(true);
    try {
      const pending=local.current;
      const recoverLocal=Boolean(fork && pending.dirty && !leaseRef.current);
      if(pending.dirty && !recoverLocal && !await flush()) return;
      if(fork) await endEditing();
      if(!stillHere())return;
      const seed=fork || !draftId ? (pending.document ?? document) : undefined;
      const result=await editLineupWorkspace(callId,fork ? null : draftId,undefined,seed);
      if(!stillHere()){
        await releaseLineupWorkspace(result).catch(()=>undefined);
        if(mounted.current&&screenFocused.current&&!local.current.dirty)await reload();
        return;
      }
      refreshVersion.current++;
      lastEdit.current=Date.now(); selectedRef.current=result.id; setDraftId(result.id); setEditing({id:result.id,token:result.token});
      applyRemote(result.workspace);setLocked(false);setSaveError(false);setMessage('');
      const row=result.workspace.drafts.find(item=>item.id===result.id);
      if(row) {
        const notes=fork ? pending.instructions : row.instructions ?? {};
        const adjusted=refreshDraftAvailability(row.document,candidates);
        setDocument(adjusted);setInstructions(notes);baseline.current=row.document;baselineInstructions.current=row.instructions ?? {};
        setHistory([]);setLayoutChanged(false);setSelectedPreset(presetFor(adjusted,preference));
        setAutoAdjusted(adjusted!==row.document);
        setDirty(adjusted!==row.document || !sameWorkValue(notes,row.instructions ?? {}));
      }
    } catch(e) {
      if(!stillHere())return;
      if(codeOf(e)==='P0066') {setLocked(true);void readLineupWorkspace(callId).then(remote=>{if(stillHere())applyRemote(remote);}).catch(()=>undefined);}
      else setMessage(t('No se pudo abrir la edición del borrador.'));
    } finally {working.current=false;if(mounted.current)setBusy(false);}
  },[captain,document,active,shared?.readOnly,busy,flush,endEditing,draftId,callId,setEditing,applyRemote,candidates,preference,setDirty,reload]);
  useEffect(()=>{
    if(!captain||!focused||!document||!shared||!active||busy||saving||working.current||autoEditAttempted.current)return;
    // One attempt per screen entry, not per refresh. Finishing, publishing,
    // losing a lock or selecting another tab must never silently reacquire it.
    autoEditAttempted.current=true;
    if(shared.readOnly||leaseRef.current||local.current.dirty||locked||activeDraft?.editorName||activeDraft?.legacy)return;
    void startEditing();
  },[captain,focused,document,shared,active,busy,saving,locked,activeDraft,startEditing]);
  async function finishEditing() {
    if(working.current || busy) return;
    working.current=true;setBusy(true);
    try {if(await flush()) {await endEditing();await reload();}}
    finally {working.current=false;setBusy(false);}
  }
  function requestReload() {
    ratingHistory.reload();
    if(busy || saving || working.current) return;
    if(local.current.dirty) setConfirmReload(true);
    else void reload();
  }
  async function vote(approved:boolean) {
    if(!draftId || !active || activeDraft?.legacy || shared?.readOnly || working.current) return;
    working.current=true; refreshVersion.current++;
    try { applyRemote(await voteLineupWorkspace(callId,draftId,approved)); }
    catch { setMessage(t('No se pudo registrar la valoración.')); }
    finally {working.current=false;}
  }
  async function requestPublish() {
    if(!editable || !document || !canPublish(document) || working.current) return;
    setBusy(true);setPublishError('');
    reviewedPublication.current=remoteRef.current?.publicationRevision ?? 0;
    try {
      const fresh=await listPlayerIncidents(clubId);
      setIncidents(fresh);setPublishIncidents(lineupIncidents(document,fresh,Date.now()));setConfirmPublish(true);
    } catch {setMessage('No se pudieron comprobar las incidencias. Reintenta antes de publicar.');}
    finally {setBusy(false);}
  }
  async function publishDraft() {
    if(!editable || !document || !canPublish(document) || working.current) return;
    working.current=true; setBusy(true);setPublishError('');
    try {
      const latest=await loadLineup(clubId,callId,captain);
      if(!latest.active){setActive(false);setConfirmPublish(false);return;}
      const updated=refreshDraftAvailability(document,latest.candidates);
      if(updated!==document){
        setCandidates(latest.candidates);setDocument(updated);setDirty(true);setConfirmPublish(false);
        setMessage(t('Han cambiado los votos. Revisa el once antes de publicar.'));return;
      }
      if(!await flush()){setConfirmPublish(false);return;}
      const current=leaseRef.current, draft=remoteRef.current?.drafts.find(row=>row.id===current?.id);
      if(!current || !draft) return;
      applyRemote(await publishLineupWorkspace(callId,current,draft.revision,reviewedPublication.current,activeIncidents(publishIncidents,Date.now()).map(i=>i.id)));
      setEditing(null);setPublished(true);setConfirmPublish(false);setMessage(t('Once publicado.'));
    } catch(e) {
      if(codeOf(e)==='P0066'||codeOf(e)==='40001') loseLease();
      else if(codeOf(e)==='P0067') {
        setConfirmPublish(false);
        setMessage(t('Otro capitán cambió el once oficial. Revísalo antes de publicar.'));
        await readLineupWorkspace(callId).then(applyRemote).catch(()=>undefined);
      } else if(codeOf(e)==='P0052') {
        try {
          const fresh=await listPlayerIncidents(clubId);setIncidents(fresh);setPublishIncidents(lineupIncidents(document,fresh,Date.now()));
          setPublishError('Las incidencias han cambiado. Revísalas y confirma de nuevo la publicación.');
        } catch {setPublishError('No se pudieron comprobar las incidencias. Cierra este aviso y vuelve a intentarlo.');}
      } else setPublishError('No se pudo publicar el once. Vuelve a intentarlo.');
    } finally {working.current=false;setBusy(false);}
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
    {shared && document ? <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap:8,paddingTop:10,paddingBottom:4,paddingRight:10}}>
        {shared.drafts.map((draft,index)=><PresetChip key={draft.id} label={draft.legacy ? t('Anterior: {{v0}}',{v0:draft.title}) : t('Borrador {{v0}}',{v0:draft.ordinal || index+1})}
          selected={draftId===draft.id} published={hasPublished && shared.publishedDraftId===draft.id} disabled={busy || saving} onPress={()=>void selectDraft(draft.id)} />)}
        {active && !shared.readOnly ? <Pressable accessibilityRole="button" accessibilityLabel={t('Crear otro borrador')} disabled={busy || saving}
          onPress={()=>void startEditing(true)} style={{justifyContent:'center',alignItems:'center',paddingHorizontal:16,minHeight:44,borderRadius:12,borderWidth:1,borderColor:colors.border}}>
          <Text style={{color:colors.primary,fontSize:23,fontWeight:'700'}}>+</Text>
        </Pressable> : null}
      </ScrollView>
      <Card title={t(hasPublished ? (pendingPublication ? 'Cambios sin publicar' : 'Alineación publicada') : 'Borrador')}>
        {activeDraft?.updatedBy ? <Body>{t('Guardado por {{v0}}',{v0:activeDraft.updatedBy})}</Body> : null}
        {saving || (dirty && !saveError && lease) ? <Body>{t('Guardando cambios…')}</Body> : null}
        {hasPublished && pendingPublication ? <Body>{t('Los jugadores siguen viendo el último once publicado.')}</Body> : null}
        {active && !shared.readOnly && !lease && (activeDraft?.editorName || locked) ? <>
          <Body>{activeDraft?.editorName ? t('{{v0}} está editando este borrador.',{v0:activeDraft.editorName}) : t('Otra sesión está editando este borrador.')}</Body>
          <Body>{t('Puedes esperar a que termine o crear otro borrador con +.')}</Body>
          <Button secondary label={t('Esperar al otro capitán')} disabled={busy} onPress={refreshInBackground} />
        </> : null}
        {active && !shared.readOnly && !lease && !activeDraft?.editorName && !locked ? <Button secondary label={t(activeDraft?.legacy ? 'Copiar para editar' : 'Editar borrador')} disabled={busy || dirty} onPress={()=>void startEditing()} /> : null}
        {editable ? <Button secondary label={t('Terminar edición')} disabled={saving} onPress={()=>void finishEditing()} /> : null}
      </Card>
    </> : null}
    {saveError ? <>
      <Body>{t('Hay cambios sin guardar en el servidor.')}</Body>
      {lease ? <Button secondary label={t('Reintentar')} disabled={saving} onPress={()=>void persist()} /> : <Body>{t('Puedes conservar estos cambios en otro borrador con +.')}</Body>}
    </> : null}
    {autoAdjusted && activeDraft ? <Body>{t('El borrador se ajustó a los últimos votos. Revísalo antes de publicar.')}</Body> : null}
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
        {renderingPoster ? <LineupShareCard onAssetLoad={posterAssetLoaded} clubName={clubName} crestUrl={shareCrestUrl} lineup={document} candidates={candidates} shirtColor={playerColor} numberColor={jerseyColor} goalkeeperColor={goalkeeperColor} /> : <LineupPitch historicalRatings={historicalRatings} incidentPlayerIds={incidentPlayerIds} goalkeeperColor={goalkeeperColor} playerColor={playerColor} jerseyColor={jerseyColor} positionLocked={positionLocked} onTogglePositionLock={editable ? () => void togglePositionLock() : undefined} showPositionLock={captain}
          reviewControls={activeDraft && !activeDraft.legacy && active && !shared?.readOnly ? <><Pressable accessibilityRole="button" accessibilityLabel={t('Votar a favor')} aria-pressed={activeDraft.myVote===true} accessibilityState={{selected:activeDraft.myVote===true}}
            onPress={()=>void vote(true)} style={{minHeight:44,justifyContent:'center',paddingHorizontal:7,opacity:activeDraft.myVote===true ? 1 : .85}}>
              <Text style={{color:'#FFFFFF',fontWeight:'700'}}>👍 {activeDraft.upVotes}</Text></Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={t('Votar en contra')} aria-pressed={activeDraft.myVote===false} accessibilityState={{selected:activeDraft.myVote===false}}
              onPress={()=>void vote(false)} style={{minHeight:44,justifyContent:'center',paddingHorizontal:7,opacity:activeDraft.myVote===false ? 1 : .85}}>
              <Text style={{color:'#FFFFFF',fontWeight:'700'}}>👎 {activeDraft.downVotes}</Text></Pressable></> : null} lineup={document} candidates={candidates} editable={editable} onDragStart={beginDrag} onChange={next => { change(next, false); setSelectedPreset(null); setLayoutChanged(true); }} onDragging={setDragging} onSelect={s => {lastEdit.current=Date.now();setSlot(s.id);}} />}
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
      {captain ? <>
        <Button label={t('Publicar alineación')} disabled={!editable || !canPublish(document) || Boolean(hasPublished && !pendingPublication)} onPress={()=>void requestPublish()} />
        {!published ? <Button secondary label={sharing ? 'Generando imagen…' : 'Generar imagen'} disabled={sharing || busy} onPress={()=>void shareImage()} /> : null}
        {!canPublish(document) ? <Body>{t('Completa las once posiciones para publicar.')}</Body> : null}
      </> : null}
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
        <Field label={t('Indicaciones')} multiline maxLength={1000} style={{ minHeight: 140 }} value={instructionText} onChangeText={value=>{lastEdit.current=Date.now();setInstructionText(value);}} />
        <Body>{t('Deja el texto vacío para quitar la indicación del borrador.')}</Body>
        <Button label={t('Aplicar indicaciones')} disabled={!editable} onPress={() => {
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
    <ConfirmDialog visible={leaving} title={t('Cambios pendientes')} description={t('Espera a que se guarden los cambios o sal sin ellos.')}
      confirmLabel={t('Seguir editando')} onCancel={()=>leaveGuard.cancel()} onConfirm={()=>leaveGuard.cancel()}>
      <Button secondary label={t('Salir sin guardar')} disabled={saving} onPress={()=>{setDirty(false);leaveGuard.proceed();}} />
    </ConfirmDialog>
    {captain && showIncidents ? <LineupIncidentsModal incidents={selectedIncidents} onDeleted={id => { setIncidents(current => current.filter(incident => incident.id !== id)); setPublishIncidents(current => current.filter(incident => incident.id !== id)); }} close={() => setShowIncidents(false)} /> : null}
    <ConfirmDialog visible={confirmPublish && !showIncidents} title={t('Publicar alineación')} dialogName={t('Publicar alineación')} description={currentPublishIncidents.length ? t('Vas a publicar una alineación con jugadores que tienen incidencias.') : t(hasPublished ? 'Los jugadores verán este once en lugar del anterior.' : 'Los jugadores verán esta alineación como el once oficial.')} confirmLabel={t('Publicar alineación')} busy={busy} disabled={!document || !canPublish(document) || !active} onCancel={() => setConfirmPublish(false)} onConfirm={() => void publishDraft()}>
      {currentPublishIncidents.length ? <Button secondary label="Consultar incidencias de jugadores" disabled={busy} onPress={() => setShowIncidents(true)} /> : null}
      {publishError ? <Body>{t(publishError)}</Body> : null}
    </ConfirmDialog>
    <ConfirmDialog visible={confirmReload} title={t('Recargar alineación')} description={t('Si recargas, se perderán los cambios sin guardar.')} confirmLabel={t('Descartar y recargar')} onCancel={() => setConfirmReload(false)} onConfirm={() => { setConfirmReload(false); void reload(); }} />
    <Modal transparent visible={published} onRequestClose={() => setPublished(false)}><View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,0.75)' }}><Card title="🎉 Once publicado"><Body>La alineación ya es oficial para el equipo.</Body><Button label={sharing ? 'Generando imagen…' : 'Generar imagen'} disabled={sharing} onPress={() => void shareImage()} /><Button secondary label="Cerrar" onPress={() => setPublished(false)} /></Card></View></Modal>
  </Screen>;
}

function normalizeHex(value: string) {
  const color = value.trim().startsWith('#') ? value.trim() : `#${value.trim()}`;
  return /^#[0-9A-Fa-f]{6}$/.test(color) ? color.toUpperCase() : null;
}

function PresetChip({ label, selected, published = false, disabled, onPress }: { label: string; selected: boolean; published?: boolean; disabled: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={published ? `${label}, ${t('Alineación publicada')}` : label} aria-pressed={selected} accessibilityState={{ selected, disabled }} disabled={disabled} onPress={onPress} style={{ position:'relative', minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: selected ? colors.primary : colors.border, backgroundColor: selected ? colors.primary : colors.surface, opacity: disabled ? 0.45 : 1 }}>
    <Text style={{ color: selected ? colors.background : colors.text, fontWeight: '700' }}>{label}</Text>
    {published ? <View testID="lineup-published-check" pointerEvents="none" style={{ position:'absolute',top:-8,right:-8,width:22,height:22,borderRadius:11,alignItems:'center',justifyContent:'center',backgroundColor:'#48A9FF',borderWidth:2,borderColor:colors.background }}><Text style={{color:'#FFFFFF',fontSize:14,fontWeight:'900'}}>✓</Text></View> : null}
  </Pressable>;
}

function presetFor(document: Lineup | null, preference: LineupLayout | null): SelectedPreset {
  if (!document) return null;
  if (preference && document.formation === preference.formation && document.slots.every(slot => preference.slots.some(saved => saved.id === slot.id && saved.x === slot.x && saved.y === slot.y))) return 'custom';
  return formationPresets.find(({ id }) => preset(id).every(point => document.slots.some(slot => slot.id === point.id && Math.abs(slot.x - point.x) < 0.001 && Math.abs(slot.y - point.y) < 0.001)))?.id ?? null;
}

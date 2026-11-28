import { type PropsWithChildren, useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { EaIdentity, type EaMetadata } from './ea-identity';
import { Body, Button, Card, Field, Heading, Screen } from '@/components/ui';
import { useResource } from '@/hooks/use-resource';
import { requireSupabase } from '@/lib/supabase';
import { colors } from '@/theme';
import { t, useLanguage } from '@/features/i18n/runtime';
import { CompetitionsScreen } from './screen';

type EaClub = EaMetadata & { id: string; name: string; platform: string; stadium: string | null };
type EaLink = { ea_club_id: string; ea_name: string; platform: string; linked_at?: string };
type Discovery = { source?: string; club: EaMetadata & { id: string; name: string; platform: string }; teams: { slug: string; name: string; id: number }[]; incomplete: boolean };
type Props = { scope: string; clubId?: string; clubName: string; admin: boolean; preview?: boolean; mode?: 'competitions' | 'settings'; embedded?: boolean };
const base = Platform.OS === 'web' ? '' : 'https://convosquad.com';
async function getEa<T>(query: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${base}/.netlify/functions/ea-clubs?${query}`, { signal: signal ?? AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error('source-unavailable');
  return response.json();
}
function EaPage({ children, embedded }: PropsWithChildren<{ embedded: boolean }>) {
  return embedded ? <View style={{ gap: 16 }}>{children}</View> : <Screen>{children}</Screen>;
}
export function EaClubCompetitions(props: Props) { return <EaClubContent key={props.scope} {...props} />; }
function EaClubContent({ scope, clubId, clubName, admin, preview = false, mode = 'competitions', embedded = false }: Props) {
  useLanguage();
  const [query, setQuery] = useState(clubName);
  const [results, setResults] = useState<{ query: string; clubs: EaClub[]; source?: string } | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<EaClub | null>(null);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [previewLink, setPreviewLink] = useState<EaLink | null>(null);
  const [exampleMode, setExampleMode] = useState(false);
  const [linkGeneration, setLinkGeneration] = useState(0);
  const [unlinkTarget, setUnlinkTarget] = useState<EaLink | null>(null);
  const [unlinkBusy, setUnlinkBusy] = useState(false);
  const [unlinkError, setUnlinkError] = useState('');
  const [revision, setRevision] = useState(0);
  const [discovery, setDiscovery] = useState<{ id: string; revision: number; value?: Discovery; error?: boolean } | null>(null);
  const loadLink = useCallback(async () => {
    if (!clubId) return null;
    const { data, error } = await requireSupabase().rpc('read_club_ea_link', { p_club_id: clubId });
    if (error) throw error;
    return data as EaLink | null;
  }, [clubId]);
  const linkResource = useResource(`ea-link:${scope}:${linkGeneration}`, loadLink, !preview && Boolean(clubId));
  const reloadLink = linkResource.reload;
  useFocusEffect(useCallback(() => { if (!preview) reloadLink(); }, [reloadLink, preview]));
  const link = preview ? previewLink : linkResource.data;
  const eaId = link?.ea_club_id;
  const eaName = link?.ea_name;
  useEffect(() => {
    if (!eaId || editing) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);
    let cancelled = false;
    void getEa<Discovery>(`id=${encodeURIComponent(eaId)}&name=${encodeURIComponent(eaName ?? '')}`, controller.signal).then(value => {
      if (!cancelled) setDiscovery({ id: eaId, revision, value });
    }).catch(() => { if (!cancelled) setDiscovery({ id: eaId, revision, error: true }); }).finally(() => clearTimeout(timeout));
    return () => { cancelled = true; clearTimeout(timeout); controller.abort(); };
  }, [eaId, eaName, revision, editing]);
  // Rediscover providers too: a team may register on VPG after linking its EA club.
  useEffect(() => {
    if (!eaId || editing) return;
    const timer = setInterval(() => setRevision(value => value + 1), 300000);
    return () => clearInterval(timer);
  }, [eaId, editing]);
  const searchControllerRef = useRef<AbortController | null>(null);
  useEffect(() => () => searchControllerRef.current?.abort(), [searchControllerRef]);
  async function search() {
    searchControllerRef.current?.abort();
    if (query.trim().length < 3 || query.trim().length > 60) { setError('Escribe entre 3 y 60 caracteres del nombre del club.'); return; }
    const controller = new AbortController(); searchControllerRef.current = controller;
    const timeout = setTimeout(() => controller.abort(), 20000);
    setSearching(true); setError(''); setResults(null); setSelected(null);
    try {
      const data = await getEa<{ clubs: EaClub[]; source?: string }>(`q=${encodeURIComponent(query.trim())}`, controller.signal);
      if (searchControllerRef.current === controller && !controller.signal.aborted) setResults({ query: query.trim(), clubs: data.clubs, ...(data.source ? { source: data.source } : {}) });
    } catch { if (searchControllerRef.current === controller) setError('No se pudo consultar EA. Inténtalo de nuevo.'); }
    finally { clearTimeout(timeout); if (searchControllerRef.current === controller) setSearching(false); }
  }
  async function confirm() {
    if (!selected || saving || (!preview && (!admin || !clubId))) return;
    setSaving(true); setError('');
    try {
      if (preview) setPreviewLink({ ea_club_id: selected.id, ea_name: selected.name, platform: selected.platform });
      else {
        const { error } = await requireSupabase().rpc('link_club_ea', {
          p_club_id: clubId!, p_ea_club_id: selected.id, p_ea_name: selected.name, p_platform: selected.platform,
          ...(link ? { p_expected_ea_id: link.ea_club_id } : {}),
        });
        if (error) throw error;
        setLinkGeneration(value => value + 1);
      }
      setEditing(false); setSelected(null); setDiscovery(null); setRevision(value => value + 1);
    } catch (cause) {
      if (typeof cause === 'object' && cause !== null && 'code' in cause && cause.code === 'P4201') { setSelected(null); reloadLink(); }
      setError(typeof cause === 'object' && cause !== null && 'code' in cause && cause.code === 'P4201'
        ? 'Otro capitán cambió la vinculación. Actualiza antes de continuar.' : 'No se pudo vincular el club. Inténtalo de nuevo.');
    } finally { setSaving(false); }
  }
  async function unlink() {
    if (!unlinkTarget || unlinkBusy || (!preview && (!admin || !clubId))) return;
    setUnlinkBusy(true); setUnlinkError('');
    try {
      if (preview) setPreviewLink(null);
      else {
        const { error } = await requireSupabase().rpc('unlink_club_ea', { p_club_id: clubId!, p_expected_ea_id: unlinkTarget.ea_club_id });
        if (error) throw error;
        setLinkGeneration(value => value + 1);
      }
      setUnlinkTarget(null); setEditing(false); setSelected(null); setResults(null); setDiscovery(null); setQuery(clubName); setError('');
    } catch (cause) {
      const stale = typeof cause === 'object' && cause !== null && 'code' in cause && cause.code === 'P4201';
      setUnlinkError(stale ? 'La vinculación cambió. Cancela y comprueba el club vinculado antes de continuar.' : 'No se pudo desvincular el club. Inténtalo de nuevo.');
      if (stale) reloadLink();
    } finally { setUnlinkBusy(false); }
  }
  const unlinkDialog = <ConfirmDialog visible={unlinkTarget !== null} title={t('Desvincular club de EA')}
    description={t('¿Desvincular {{name}} (ID {{id}})? Tu club, jugadores y convocatorias se conservarán.', { name: unlinkTarget?.ea_name ?? '', id: unlinkTarget?.ea_club_id ?? '' })}
    confirmLabel={t('Confirmar desvinculación')} busy={unlinkBusy} onConfirm={() => { void unlink(); }} onCancel={() => { if (!unlinkBusy) setUnlinkTarget(null); }}>
    {unlinkError ? <Text accessibilityRole="alert" style={{ color: colors.danger }}>{t(unlinkError)}</Text> : null}
  </ConfirmDialog>;
  function edit() { setEditing(true); setSelected(null); setResults(null); setError(''); }
  if (exampleMode) return <CompetitionsScreen scope={`${scope}:example`} clubName="WABI SABI" preview exampleMode onChangeEa={() => setExampleMode(false)} eaName="Wabi Sabi" />;
  if (!preview && linkResource.isLoading && !link) return <EaPage embedded={embedded}><Heading title={t('Competiciones')} /><ActivityIndicator color={colors.primary} /></EaPage>;
  if (!preview && linkResource.error) return <EaPage embedded={embedded}><Heading title={t('Competiciones')} /><Body>{t('No se pudo cargar la vinculación del club.')}</Body><Button label="Reintentar" onPress={reloadLink} /></EaPage>;
  if (link && !editing) {
    const current = discovery?.id === eaId ? discovery : null;
    const match = current?.value?.teams.length === 1 && !current.value.incomplete ? current.value.teams[0] : null;
    if (mode === 'competitions' && match) return <><CompetitionsScreen scope={`${scope}:${eaId}`} clubName={clubName || link.ea_name} teamSlug={match.slug} preview={preview} {...(!preview && clubId ? { historyClubId: clubId } : {})} eaName={link.ea_name} eaId={link.ea_club_id} eaMetadata={current?.value?.club} {...(current?.value?.source === 'vpg' ? { sourceNotice: 'EA no está disponible. El identificador de este club se ha comprobado en VPG.' } : {})} /></>;
    return <EaPage embedded={embedded}>{embedded ? null : <Heading title={t(mode === 'settings' ? 'Editar información' : 'Competiciones')} subtitle={clubName || link.ea_name} />}
      <Card title={t('Club de EA vinculado')}><EaIdentity name={link.ea_name} id={link.ea_club_id} metadata={current?.value?.club} /><Body>{t(preview ? 'Esta demostración no modifica la vinculación de ningún club.' : 'La vinculación está compartida con los miembros del club.')}</Body></Card>
      {mode === 'settings' ? null : !current || current.revision !== revision ? <><ActivityIndicator color={colors.primary} /><Body>{t('Buscando tus competiciones en VPG…')}</Body></> : current.error ? <Body>{t('EA está vinculado, pero no se pudo consultar VPG. Tu vinculación se conserva.')}</Body> : <Body>{t(current.value?.incomplete ? 'La búsqueda en VPG está incompleta. Prueba a actualizar.' : current.value?.teams.length ? 'Hay varios equipos de VPG asociados. Necesitamos revisar la coincidencia.' : 'Todavía no encontramos un equipo de VPG con este identificador de EA. Volveremos a comprobarlo al actualizar.')}</Body>}
      {mode !== 'settings' && current && current.revision === revision ? <Button label="Actualizar" onPress={() => setRevision(value => value + 1)} /> : null}
      {mode === 'settings' && (admin || preview) ? <><Button secondary label="Cambiar club de EA" onPress={edit} /><Button secondary label="Desvincular club de EA" onPress={() => { setUnlinkTarget(link); setUnlinkError(''); }} /></> : null}
      {!preview && mode === 'competitions' ? <Button secondary label="Histórico del club" onPress={() => router.push('/club-history')} /> : null}
      {mode === 'settings' ? unlinkDialog : null}
    </EaPage>;
  }
  return <EaPage embedded={embedded}>{embedded ? <Text style={{ color: colors.text, fontSize: 20, fontWeight: '700' }}>{t('Vincula tu club de EA')}</Text> : <Heading title={t('Vincula tu club de EA')} subtitle={t('Busca tu club para empezar a consultar sus competiciones.')} />}
    {preview ? <Card title={t('VISTA PREVIA')}><Body>{t('Esta demostración no modifica la vinculación de ningún club.')}</Body></Card> : null}
    {!admin && !preview ? <Card><Body>{t('Un capitán debe vincular el club de EA. Después todos los miembros podrán ver las competiciones.')}</Body><Button secondary label="Actualizar" onPress={reloadLink} /></Card> : <>
      <Card><Body>{t('PS5 · Xbox Series X|S · PC')}</Body><Body>{t('No necesitas iniciar sesión en EA ni compartir tu contraseña.')}</Body>
        <Field label={t('Nombre del club en EA')} value={query} editable={!saving} onChangeText={value => { searchControllerRef.current?.abort(); searchControllerRef.current = null; setSearching(false); setQuery(value); setResults(null); setSelected(null); setError(''); }} autoCapitalize="none" onSubmitEditing={() => { void search(); }} />
        <Button label={searching ? 'Buscando en EA…' : 'Buscar club en EA'} disabled={searching || saving} onPress={() => { void search(); }} />
      </Card>
      {error ? <Text accessibilityRole="alert" style={{ color: colors.danger }}>{t(error)}</Text> : null}
      {results?.source === 'vpg' ? <Card title={t('Consulta directa de EA no disponible')}><Body>{t('Mostramos clubes publicados por VPG con identificador de EA. Otros clubes pueden no aparecer.')}</Body></Card> : null}
      {results && !results.clubs.length ? <Body>{t(results.source === 'vpg' ? 'No se encontraron clubes en la alternativa de VPG. Puedes volver a intentarlo más tarde.' : 'No se encontraron clubes. Prueba el nombre tal como aparece en EA, incluidos los espacios.')}</Body> : null}
      {results?.clubs.map(club => <Card key={club.id}><EaIdentity name={club.name} id={club.id} metadata={club} /><Body>{t('PS5 · Xbox Series X|S · PC')}</Body><Button secondary label={selected?.id === club.id ? 'Club seleccionado' : 'Seleccionar este club'} disabled={saving} onPress={() => setSelected(club)} /></Card>)}
      {selected ? <Card title={t('Confirmar vinculación')}><EaIdentity name={selected.name} id={selected.id} metadata={selected} /><Body>{t('¿Vincular {{name}} (ID {{id}}) con tu club de ConvoSquad?', { name: selected.name, id: selected.id })}</Body><Body>{t(preview ? 'Esta demostración no modifica la vinculación de ningún club.' : 'La vinculación estará disponible para todos los miembros del club.')}</Body><Button label={saving ? 'Guardando…' : 'Confirmar vinculación'} disabled={saving} onPress={() => { void confirm(); }} /><Button secondary label="Cancelar" disabled={saving} onPress={() => setSelected(null)} /></Card> : null}
      {link ? <Button secondary label="Mantener vinculación actual" disabled={saving} onPress={() => { setEditing(false); setError(''); }} /> : null}
    </>}
    {!preview && mode === 'competitions' ? <Button secondary label="Histórico del club" onPress={() => router.push('/club-history')} /> : null}
    {preview ? <Button secondary label="Explorar ejemplo de WABI SABI" onPress={() => setExampleMode(true)} /> : null}
  </EaPage>;
}

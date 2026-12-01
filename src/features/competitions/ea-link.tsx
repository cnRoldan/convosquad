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
import { useAuth } from '@/features/auth/auth-context';
import { invalidateEaLink, useEaLinkRevision } from './link-revision';

type EaClub = EaMetadata & { id: string; name: string; platform: string; stadium: string | null };
type EaLink = { ea_club_id: string; ea_name: string; platform: string; linked_at?: string };
type Discovery = { source?: string; club: EaMetadata & { id: string; name: string; platform: string }; teams: { slug: string; name: string; id: number }[]; incomplete: boolean };
type Props = { scope: string; clubId?: string; clubTimeZone?: string; clubName: string; admin: boolean; preview?: boolean; mode?: 'competitions' | 'settings'; embedded?: boolean };
const base = Platform.OS === 'web' ? '' : 'https://convosquad.com';
async function getEa<T>(query: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${base}/.netlify/functions/ea-clubs?${query}`, { signal: signal ?? AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error('source-unavailable');
  return response.json();
}
function EaPage({ children, embedded, onRefresh, refreshing }: PropsWithChildren<{ embedded: boolean; onRefresh?: (() => void) | undefined; refreshing?: boolean | undefined }>) {
  return embedded ? <View style={{ gap: 16 }}>{children}</View> : <Screen onRefresh={onRefresh} refreshing={refreshing ?? false} webPullToRefresh={Boolean(onRefresh)}>{children}</Screen>;
}
export function EaClubCompetitions(props: Props) { return <EaClubContent key={props.scope} {...props} />; }
function EaClubContent({ scope, clubId, clubTimeZone, clubName, admin, preview = false, mode = 'competitions', embedded = false }: Props) {
  useLanguage();
  const { session } = useAuth();
  const accountId = session?.user.id;
  const linkGeneration = useEaLinkRevision(accountId, clubId);
  const [query, setQuery] = useState(clubName);
  const [results, setResults] = useState<{ query: string; clubs: EaClub[]; source?: string } | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<EaClub | null>(null);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [previewLink, setPreviewLink] = useState<EaLink | null>(null);
  const [exampleMode, setExampleMode] = useState(false);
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
    }).catch(() => { if (!cancelled) setDiscovery(previous => ({ id: eaId, revision, error: true, ...(previous?.id === eaId && previous.value ? { value: previous.value } : {}) })); }).finally(() => clearTimeout(timeout));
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
        const { data, error } = await requireSupabase().rpc('link_club_ea', {
          p_club_id: clubId!, p_ea_club_id: selected.id, p_ea_name: selected.name, p_platform: selected.platform,
          ...(link ? { p_expected_ea_id: link.ea_club_id } : {}),
        });
        if (error) throw error;
        if (!data || typeof data !== 'object' || Array.isArray(data) || data.ea_club_id !== selected.id) throw new Error('Unconfirmed EA link');
        invalidateEaLink(accountId, clubId);
      }
      setEditing(false); setSelected(null); setResults(null); setDiscovery(null); setRevision(value => value + 1);
      if (!preview && mode === 'settings') router.replace('/competitions');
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
        invalidateEaLink(accountId, clubId);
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
  if (!preview && linkResource.isLoading && !link) return <EaPage embedded={embedded}>{embedded ? null : <Heading title={t('Competiciones')} />}<ActivityIndicator color={colors.primary} /></EaPage>;
  if (!preview && linkResource.error) return <EaPage embedded={embedded}>{embedded ? null : <Heading title={t('Competiciones')} />}<Body>{t('No se pudo cargar la vinculación del club.')}</Body><Button label="Reintentar" onPress={reloadLink} /></EaPage>;
  if (link && !editing) {
    const current = discovery?.id === eaId ? discovery : null;
    const match = current?.value?.teams.length === 1 && !current.value.incomplete ? current.value.teams[0] : null;
    if (mode === 'competitions' && !preview) {
      const discovering = !current || current.revision !== revision;
      const discoveryNotice = discovering ? 'Buscando tus competiciones en VPG…'
        : current.error ? 'EA está vinculado, pero no se pudo consultar VPG. Tu vinculación se conserva.'
        : current.value?.incomplete ? 'La búsqueda en VPG está incompleta. Prueba a actualizar.'
        : current.value?.teams.length && !match ? 'Hay varios equipos de VPG asociados. Necesitamos revisar la coincidencia.'
        : !match ? 'Todavía no encontramos un equipo de VPG con este identificador de EA. Volveremos a comprobarlo al actualizar.' : undefined;
      return <CompetitionsScreen scope={`${scope}:${eaId}:${link.platform}`} clubName={clubName || link.ea_name} teamSlug={match?.slug} preview={preview} clubId={preview ? undefined : clubId} clubTimeZone={clubTimeZone}
        eaName={link.ea_name} eaId={link.ea_club_id} eaMetadata={current?.value?.club}
        discoveryNotice={discoveryNotice} discoveryCanRetry={Boolean(current?.error || current?.value?.incomplete)} discovering={discovering} onDiscover={() => setRevision(value => value + 1)}
        {...(current?.value?.source === 'vpg' ? { sourceNotice: 'EA no está disponible. El identificador de este club se ha comprobado en VPG.' } : {})} />;
    }
    return <EaPage embedded={embedded}>{embedded ? null : <Heading title={t(mode === 'settings' ? 'Editar información' : 'Competiciones')} subtitle={clubName || link.ea_name} />}
      <Card title={t('Club de EA vinculado')}><EaIdentity name={link.ea_name} id={link.ea_club_id} metadata={current?.value?.club} /><Body>{t(preview ? 'Esta demostración no modifica la vinculación de ningún club.' : 'La vinculación está compartida con los miembros del club.')}</Body></Card>
      {mode === 'settings' && (admin || preview) ? <><Button secondary label="Cambiar club de EA" onPress={edit} /><Button secondary label="Desvincular club de EA" onPress={() => { setUnlinkTarget(link); setUnlinkError(''); }} /></> : null}
      {mode === 'settings' ? unlinkDialog : null}
      {preview && mode === 'competitions' ? <Button secondary label="Explorar ejemplo de WABI SABI" onPress={() => setExampleMode(true)} /> : null}
    </EaPage>;
  }
  if (selected) return <EaPage embedded={embedded}>
    {selected ? <ConfirmDialog visible title={t('Confirmar vinculación')}
        description={t('¿Vincular {{name}} (ID {{id}}) con tu club de ConvoSquad?', { name: selected.name, id: selected.id })}
        confirmLabel={t('Confirmar vinculación')} busy={saving} onConfirm={() => { void confirm(); }} onCancel={() => { if (!saving) { setSelected(null); setError(''); } }}>
        <EaIdentity name={selected.name} id={selected.id} metadata={selected} />
        <Body>{t(preview ? 'Esta demostración no modifica la vinculación de ningún club.' : 'La vinculación estará disponible para todos los miembros del club.')}</Body>
        {error ? <Text accessibilityRole="alert" style={{ color: colors.danger }}>{t(error)}</Text> : null}
      </ConfirmDialog> : null}
  </EaPage>;
  return <EaPage embedded={embedded} onRefresh={!preview && !admin && mode === 'competitions' ? reloadLink : undefined} refreshing={linkResource.isLoading}>{embedded ? null : <Heading title={t('Vincula tu club de EA')} subtitle={t('Busca tu club para empezar a consultar sus competiciones.')} />}
    {preview ? <Card title={t('VISTA PREVIA')}><Body>{t('Esta demostración no modifica la vinculación de ningún club.')}</Body></Card> : null}
    {!admin && !preview ? <Card><Body>{t('Un capitán debe vincular el club de EA. Después todos los miembros podrán ver las competiciones.')}</Body></Card> : <>
      <Card><Body>{t('PS5 · Xbox Series X|S · PC')}</Body><Body>{t('No necesitas iniciar sesión en EA ni compartir tu contraseña.')}</Body>
        <Field label={t('Nombre del club en EA')} value={query} editable={!saving} onChangeText={value => { searchControllerRef.current?.abort(); searchControllerRef.current = null; setSearching(false); setQuery(value); setResults(null); setSelected(null); setError(''); }} autoCapitalize="none" onSubmitEditing={() => { void search(); }} />
        <Button label={searching ? 'Buscando en EA…' : 'Buscar club en EA'} disabled={searching || saving} onPress={() => { void search(); }} />
      </Card>
      {error ? <Text accessibilityRole="alert" style={{ color: colors.danger }}>{t(error)}</Text> : null}
      {results?.source === 'vpg' ? <Card title={t('Consulta directa de EA no disponible')}><Body>{t('Mostramos clubes publicados por VPG con identificador de EA. Otros clubes pueden no aparecer.')}</Body></Card> : null}
      {results && !results.clubs.length ? <Body>{t(results.source === 'vpg' ? 'No se encontraron clubes en la alternativa de VPG. Puedes volver a intentarlo más tarde.' : 'No se encontraron clubes. Prueba el nombre tal como aparece en EA, incluidos los espacios.')}</Body> : null}
      {results?.clubs.map(club => <Card key={club.id}><EaIdentity name={club.name} id={club.id} metadata={club} /><Body>{t('PS5 · Xbox Series X|S · PC')}</Body><Button secondary label="Seleccionar este club" disabled={saving} onPress={() => { setSelected(club); setError(''); }} /></Card>)}

      {link ? <Button secondary label="Mantener vinculación actual" disabled={saving} onPress={() => { setEditing(false); setError(''); }} /> : null}
    </>}
    {preview ? <Button secondary label="Explorar ejemplo de WABI SABI" onPress={() => setExampleMode(true)} /> : null}
  </EaPage>;
}

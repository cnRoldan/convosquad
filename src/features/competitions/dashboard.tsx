import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Body, Button, Card } from '@/components/ui';
import { useAuth } from '@/features/auth/auth-context';
import { useClub } from '@/features/clubs/club-context';
import { intlLocale, t, useLanguage } from '@/features/i18n/runtime';
import { useResource } from '@/hooks/use-resource';
import { requireSupabase } from '@/lib/supabase';
import { colors } from '@/theme';
import { useEaLinkRevision } from './link-revision';

type Link = { ea_club_id: string; ea_name: string };
export function DashboardClubLink({ clubId, admin }: { clubId: string; admin: boolean }) {
  useLanguage();
  const { session } = useAuth();
  const revision = useEaLinkRevision(session?.user.id, clubId);
  const load = useCallback(async () => {
    const result = await requireSupabase().rpc('read_club_ea_link', { p_club_id: clubId });
    if (result.error) throw result.error;
    return result.data as Link | null;
  }, [clubId]);
  const result = useResource(`dashboard-link:${session?.user.id}:${clubId}:${revision}`, load, Boolean(session));
  const reload = result.reload;
  useFocusEffect(useCallback(() => { reload(); }, [reload]));
  return <Card title={t('Club de EA vinculado')}>
    {result.error ? <><Body>{t('No se pudo cargar la vinculación del club.')}</Body><Button secondary label="Reintentar" onPress={reload} /></> :
      result.isLoading && !result.data ? <Body>{t('Cargando…')}</Body> :
      result.data ? <View style={styles.record}><Text style={styles.value}>{result.data.ea_name}</Text><Text style={styles.detail}>ID {result.data.ea_club_id}</Text></View> :
      <Body>{t('Todavía no hay un club de EA vinculado.')}</Body>}
    {admin ? <Button secondary label={t('Gestionar vinculación de EA')} onPress={() => router.push('/club-info')} /> : null}
  </Card>;
}

type Leader = { value: number; names: (string | null)[] };
type Records = {
  since: string | null; coverageWarning: boolean;
  leaders: Partial<Record<'goals' | 'assists' | 'calls' | 'cleanSheets', Leader>>;
  goalkeepers: { player_id: string; name: string | null; clean_sheets: number; keeper_matches: number }[];
  callRank: { id: string; name: string; value: number }[];
};
type VpgHonour = { name: string; season: number };
const categories = [
  { key: 'goals', label: 'Máximo goleador', unit: 'Goles' },
  { key: 'assists', label: 'Máximo asistente', unit: 'Asistencias' },
  { key: 'calls', label: 'Más convocatorias', unit: 'Convocatorias' },
  { key: 'cleanSheets', label: 'Más porterías a cero', unit: 'Porterías a cero' },
] as const;

function useClubRecords(clubId: string) {
  const { session } = useAuth();
  const revision = useEaLinkRevision(session?.user.id, clubId);
  const load = useCallback(async () => {
    const { data, error } = await requireSupabase().rpc('read_club_dashboard_records', { p_club_id: clubId });
    if (error) throw error;
    return data as Records | null;
  }, [clubId]);
  const resource = useResource(`dashboard-records:${session?.user.id}:${clubId}:${revision}`, load, Boolean(session));
  const { reload } = resource;
  useFocusEffect(useCallback(() => { reload(); }, [reload]));
  return resource;
}
export function DashboardClubRecords({ clubId, includeHonour = true }: { clubId: string; includeHonour?: boolean }) {
  useLanguage();
  const { session } = useAuth();
  const { activeClub } = useClub();
  const records = useClubRecords(clubId);
  const loadHonour = useCallback(async () => {
    const { data, error } = await requireSupabase().rpc('read_club_tournament_record', { p_club_id: clubId });
    if (error) throw error;
    return ((data as { vpgHonours?: VpgHonour[] } | null)?.vpgHonours ?? [])[0] ?? null;
  }, [clubId]);
  const honours = useResource(`dashboard-honours:${session?.user.id}:${clubId}`, loadHonour, Boolean(session && includeHonour));
  const { reload } = records;
  const { reload: reloadHonours } = honours;
  useFocusEffect(useCallback(() => { reloadHonours(); }, [reloadHonours]));
  const format = new Intl.NumberFormat(intlLocale());
  const since = records.data?.since
    ? new Intl.DateTimeFormat(intlLocale(), { dateStyle: 'medium', timeZone: activeClub?.timezone }).format(new Date(records.data.since))
    : null;
  return <Card title={t('Hitos y récords')}>
    {records.isLoading && !records.data ? <Body>{t('Cargando histórico…')}</Body> : null}
    {records.error ? <><Body>{t('No se pudieron cargar los récords del club.')}</Body><Button secondary label="Reintentar" onPress={reload} /></> : null}
    {records.data ? <>
      {categories.map(({ key, label, unit }) => {
        const leader = records.data?.leaders[key];
        if (!leader?.value || !leader.names?.length) return null;
        const names = leader.names.slice(0, 3).map(name => name ?? t('Jugador de EA')).join(' · ');
        return <View key={key} style={styles.record}>
          <Text style={styles.detail}>{t(label)} · {t(unit)}: {format.format(leader.value)}</Text>
          <Text style={styles.value}>{names}{leader.names.length > 3 ? ` +${leader.names.length - 3}` : ''}</Text>
        </View>;
      })}
      {!Object.keys(records.data.leaders).length && !honours.data ? <Body>{t('Los récords aparecerán cuando haya partidos de EA guardados o convocatorias finalizadas con alineación publicada.')}</Body> : null}
      {since && (records.data.leaders.goals || records.data.leaders.assists || records.data.leaders.cleanSheets) ? <Text style={styles.detail}>{t('Archivo de EA desde {{date}}', { date: since })}{records.data.coverageWarning ? ` · ${t('Cobertura parcial')}` : ''}</Text> : null}
      {records.data.leaders.calls ? <Text style={styles.detail}>{t('Las convocatorias cuentan titulares y suplentes de alineaciones publicadas.')}</Text> : null}
    </> : null}
    {honours.data ? <View style={styles.record}>
      <Text style={styles.detail}>{t('Título verificado de VPG')} · {t('Temporada {{n}}', { n: honours.data.season })}</Text>
      <Text style={styles.value}>{honours.data.name}</Text>
    </View> : null}
    <Button secondary label={t('Ver estadísticas')} onPress={() => router.navigate({ pathname: '/club-history', params: { view: 'stats', back: '/home' } })} />
  </Card>;
}

export function ClubRecordDetails({ clubId, kind }: { clubId: string; kind: 'goalkeepers' | 'calls' }) {
  useLanguage();
  const result = useClubRecords(clubId);
  return <Card title={t(kind === 'calls' ? 'Convocados en ConvoSquad' : 'Porterías a cero')}>
    {result.error ? <><Body>{t('No se pudieron cargar los récords del club.')}</Body><Button secondary label="Reintentar" onPress={result.reload} /></> : null}
    {result.isLoading && !result.data ? <Body>{t('Cargando histórico…')}</Body> : null}
    {result.data && kind === 'calls' ? <>
      <Body>{t('Las convocatorias cuentan titulares y suplentes de alineaciones publicadas.')}</Body>
      {!result.data.callRank.length ? <Body>{t('Todavía no hay convocatorias finalizadas con alineación publicada en este período.')}</Body> : null}
      {result.data.callRank.map(player => <View key={player.id} style={styles.record}>
        <Text style={styles.value}>{player.name}</Text><Text style={styles.detail}>{t('Convocatorias')}: {player.value}</Text>
      </View>)}
    </> : null}
    {result.data && kind === 'goalkeepers' ? <>
      <Body>{t('Solo se cuentan las porterías a cero que EA acredita a un portero.')}</Body>
      {!result.data.goalkeepers.length ? <Body>{t('Todavía no hay registros verificables de porteros.')}</Body> : null}
      {result.data.goalkeepers.map(player => <View key={player.player_id} style={styles.record}>
        <Text style={styles.value}>{player.name ?? t('Jugador de EA')}</Text>
        <Text style={styles.detail}>{t('Porterías a cero')}: {player.clean_sheets} · {t('{{n}} registros de partido', { n: player.keeper_matches })}</Text>
      </View>)}
    </> : null}
  </Card>;
}

const styles = StyleSheet.create({
  record: { gap: 4, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border, paddingTop: 8 },
  value: { color: colors.text, fontSize: 16, fontWeight: '700' },
  detail: { color: colors.muted, fontSize: 13 },
});

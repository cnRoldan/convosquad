import { useCallback, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Body, Button, Card, Options, styles as uiStyles } from '@/components/ui';
import { NavigationIcon } from '@/components/navigation-icon';
import { intlLocale, t, useLanguage } from '@/features/i18n/runtime';
import { useResource } from '@/hooks/use-resource';
import { requireSupabase } from '@/lib/supabase';
import { colors } from '@/theme';
import { isRelayTournament } from './model';

type Match = { id: string; opponent: string; goalsFor: number; goalsAgainst: number; sourceUrl: string | null; linked: boolean };
type Tournament = { id: string; edition: number; organizer: string; name: string; day: string; placement: number | null; sourceUrl: string; matches: Match[] };
type VpgHonour = { id: string; name: string; slug: string; season: number; played: number; points: number };
type Record = {
  titles: number; tournamentCount: number; officialMatches: number; officialWins: number; officialDraws: number; officialLosses: number;
  officialGoalsFor: number; officialGoalsAgainst: number;
  archive: { matches: number; scored: number; wins: number; draws: number; losses: number; goalsFor: number | null; goalsAgainst: number | null; linked: number };
  playerMatchCoverage?: number;
  officialPlayers?: { id: string; name: string | null; edition: number; platform: string; appearances: number; goals: number | null; assists: number | null }[];
  tournaments: Tournament[];
  vpgHonours?: VpgHonour[];
};
const tournamentUrl = /^https:\/\/transferplay\.app\/en\/organizations\/[a-z0-9-]+\/leagues\/[a-z0-9-]+\/[a-z0-9-]+$/;
const matchUrl = /^https:\/\/transferplay\.app\/en\/matches\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const dayLabel = (value: string) => new Intl.DateTimeFormat(intlLocale(), { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value));

type TournamentRecordProps = { clubId: string; accountId: string; eaClubId?: string };
function useClubTournamentRecord({ clubId, accountId, eaClubId }: TournamentRecordProps) {
  const load = useCallback(async () => {
    const { data, error } = await requireSupabase().rpc('read_club_tournament_record', { p_club_id: clubId, ...(eaClubId ? { p_ea_club_id: eaClubId } : {}) });
    if (error) throw error;
    return data as Record | null;
  }, [clubId, eaClubId]);
  const result = useResource(`club-tournaments:${accountId}:${clubId}:${eaClubId ?? ''}`, load);
  const { reload } = result;
  useFocusEffect(useCallback(() => { reload(); }, [reload]));
  return result;
}

const podiumDesign = {
  1: { icon: 'trophy', color: '#F0C96D', surface: '#382D1B', border: '#655237' },
  2: { icon: 'medal', color: '#D2DFE9', surface: '#293139', border: '#4C5A64' },
  3: { icon: 'medal', color: '#E6AB7F', surface: '#392A22', border: '#674838' },
} as const;

function isPodium(place: number | null): place is keyof typeof podiumDesign {
  return place === 1 || place === 2 || place === 3;
}

function PodiumMark({ place }: { place: keyof typeof podiumDesign }) {
  const design = podiumDesign[place];
  return <View testID={`palmares-podium-${place}`} accessible={false} importantForAccessibility="no" aria-hidden
    style={[styles.podiumMark, { backgroundColor: design.surface, borderColor: design.border }]}>
    <NavigationIcon name={design.icon} color={design.color} />
  </View>;
}

function PlacementLabel({ place }: { place: number | null }) {
  const label = place === 1 ? t('Campeón') : place === 2 ? t('Subcampeón') :
    place === null ? t('Participación') : t('{{n}}.º puesto', { n: place });
  return <Text style={[styles.placement, { color: isPodium(place) ? podiumDesign[place].color : colors.muted }]}>{label}</Text>;
}

function VpgHonourCard({ honour }: { honour: VpgHonour }) {
  return <Card title={honour.name} action={<PodiumMark place={1} />}>
    <Body>VPG España · {t('Temporada {{n}}', { n: honour.season })}</Body>
    <PlacementLabel place={1} />
    <Body>{t('{{n}} partidos · {{points}} puntos', { n: honour.played, points: honour.points })}</Body>
    {/^[a-z0-9-]{1,80}$/.test(honour.slug) && Number.isSafeInteger(honour.season) ? <Button secondary label="Ver tabla final en VPG" onPress={() => {
      void Linking.openURL(`https://api.virtualprogaming.com/public/leagues/${honour.slug}/table/?season=${honour.season}`).catch(() => undefined);
    }} /> : null}
  </Card>;
}
function TransferPlayHonourCard({ item }: { item: Tournament }) {
  return <Card title={item.name} action={isPodium(item.placement) ? <PodiumMark place={item.placement} /> : undefined}>
    <Body>{item.organizer} · FC {item.edition} · {dayLabel(item.day)}</Body>
    <PlacementLabel place={item.placement} />
    {tournamentUrl.test(item.sourceUrl) ? <Button secondary label="Ver torneo en TransferPlay" onPress={() => { void Linking.openURL(item.sourceUrl).catch(() => undefined); }} /> : null}
  </Card>;
}

export function ClubPalmares(props: TournamentRecordProps) {
  useLanguage();
  const { data, error, isLoading, reload } = useClubTournamentRecord(props);
  if (error) return <Card><Body>{t('No se pudo cargar el palmarés.')}</Body><Button secondary label="Reintentar" onPress={reload} /></Card>;
  if (isLoading && !data) return <Body>{t('Cargando histórico…')}</Body>;
  const vpg = data?.vpgHonours ?? [];
  const podiums = (data?.tournaments ?? []).filter(row => isPodium(row.placement));
  const relays = podiums.filter(row => isRelayTournament(row.name));
  const others = podiums.filter(row => !isRelayTournament(row.name));
  return <>
    {typeof data?.titles === 'number' ? <Card
      title={t('Títulos verificados')}
      action={<Text testID="palmares-title-total" style={styles.titleTotal}>{new Intl.NumberFormat(intlLocale()).format(data.titles)}</Text>}
    /> : null}
    <Text accessibilityRole="header" style={uiStyles.cardTitle}>VPG</Text>
    {vpg.length ? vpg.map(honour => <VpgHonourCard key={honour.id} honour={honour} />) : <Card><Body>{t('Todavía no hay títulos de VPG verificados.')}</Body></Card>}
    <Text accessibilityRole="header" style={uiStyles.cardTitle}>{t('Relámpagos de TransferPlay')}</Text>
    {relays.length ? relays.map(item => <TransferPlayHonourCard key={item.id} item={item} />) : <Card><Body>{t('Todavía no hay podios verificados en relámpagos.')}</Body></Card>}
    {others.length ? <>
      <Text accessibilityRole="header" style={uiStyles.cardTitle}>{t('Otros torneos de TransferPlay')}</Text>
      {others.map(item => <TransferPlayHonourCard key={item.id} item={item} />)}
    </> : null}
    {data && data.tournamentCount > data.tournaments.length ? <Body>{t('Se muestran los podios de los 25 torneos más recientes.')}</Body> : null}
  </>;
}

export function OfficialResultsSummary(props: TournamentRecordProps) {
  useLanguage();
  const { data, error, reload } = useClubTournamentRecord(props);
  if (error) return <Card title={t('Resultados oficiales de TransferPlay')}><Body>{t('No se pudo cargar el histórico.')}</Body><Button secondary label="Reintentar" onPress={reload} /></Card>;
  return data?.officialMatches ? <OfficialResultsCard data={data} /> : null;
}

function OfficialResultsCard({ data }: { data: Record }) {
  return <Card title={t('Resultados oficiales de TransferPlay')}>
    <Body>{t('{{n}} partidos · {{wins}} V · {{draws}} E · {{losses}} D · {{gf}}–{{ga}} en goles', { n: data.officialMatches, wins: data.officialWins, draws: data.officialDraws, losses: data.officialLosses, gf: data.officialGoalsFor, ga: data.officialGoalsAgainst })}</Body>
    <Body>{t('Los resultados oficiales se muestran por separado y no se suman dos veces al histórico de EA.')}</Body>
    {data.archive.linked > 0 ? <Body>{t('{{n}} resultados oficiales ya están enlazados al archivo de EA.', { n: data.archive.linked })}</Body> : null}
  </Card>;
}

export function ClubTournamentRecord(props: TournamentRecordProps) {
  useLanguage();
  const [filter, setFilter] = useState<'all' | 'titles'>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const { data, error, isLoading, reload } = useClubTournamentRecord(props);
  if (error) return <Card title={t('Palmarés')}><Body>{t('No se pudo cargar el palmarés.')}</Body><Button secondary label="Reintentar" onPress={reload} /></Card>;
  if (isLoading && !data) return <Card title={t('Palmarés')}><Body>{t('Cargando histórico…')}</Body></Card>;
  if (!data || !(data.tournamentCount || data.vpgHonours?.length)) return <Card title={t('Palmarés')}><Body>{t('Todavía no hay torneos verificados para este club de EA.')}</Body></Card>;
  const vpgHonours = data.vpgHonours ?? [];
  const tournaments = data.tournaments.filter(item => filter === 'all' || item.placement === 1);
  return <>
    <Card title={t('Palmarés')}>
      <Body>{t('Títulos verificados: {{titles}} · Torneos registrados: {{tournaments}}', { titles: data.titles, tournaments: data.tournamentCount + vpgHonours.length })}</Body>
      <Options asTabs value={filter} options={[{ value: 'all', label: t('Torneos') }, { value: 'titles', label: t('Solo títulos') }]} onChange={setFilter} />
      {!tournaments.length && !vpgHonours.length ? <Body>{t('No hay títulos en los torneos recientes.')}</Body> : null}
      {data.tournamentCount > data.tournaments.length ? <Body>{t('Se muestran los 25 torneos más recientes.')}</Body> : null}
    </Card>
    {vpgHonours.map(honour => <VpgHonourCard key={honour.id} honour={honour} />)}
    {data.officialMatches ? <OfficialResultsCard data={data} /> : null}
    {data.archive.linked > 0 ? <Card title={t('Archivo EA con marcadores oficiales')}>
      <Body>{t('{{n}} partidos · {{wins}} V · {{draws}} E · {{losses}} D · {{gf}}–{{ga}} en goles', { n: data.archive.scored, wins: data.archive.wins, draws: data.archive.draws, losses: data.archive.losses, gf: data.archive.goalsFor, ga: data.archive.goalsAgainst })}</Body>
      {data.archive.scored < data.archive.matches ? <Body>{t('Partidos sin marcador verificable: {{n}}', { n: data.archive.matches - data.archive.scored })}</Body> : null}
    </Card> : null}
    {data.officialMatches ? <Card title={t('Jugadores en torneos')}>
      <Body>{t('Estadísticas de EA disponibles en {{linked}} de {{total}} resultados oficiales.', { linked: data.playerMatchCoverage ?? 0, total: data.officialMatches })}</Body>
      {data.officialPlayers?.slice(0,50).map(player => <View key={`${player.edition}:${player.platform}:${player.id}`} style={styles.match}>
        <Text style={styles.score}>{player.name ?? t('Jugador de EA')} · FC {player.edition}</Text>
        <Body>{t(player.appearances === 1 ? '1 partido · {{goals}} goles · {{assists}} asistencias' : '{{n}} partidos · {{goals}} goles · {{assists}} asistencias', { n: player.appearances, goals: player.goals ?? '—', assists: player.assists ?? '—' })}</Body>
      </View>)}
    </Card> : null}
    {tournaments.map(item => <Card key={item.id} title={item.name} action={isPodium(item.placement) ? <PodiumMark place={item.placement} /> : undefined}>
      <Body>{item.organizer} · FC {item.edition} · {dayLabel(item.day)}</Body>
      <PlacementLabel place={item.placement} />
      {item.matches.length ? <Button secondary label="Ver resultados oficiales" accessibilityLabel={`${t('Ver resultados oficiales')}: ${item.name}`} expanded={openId === item.id} onPress={() => setOpenId(openId === item.id ? null : item.id)} /> : null}
      {openId === item.id ? item.matches.map(match => <View key={match.id} style={styles.match}>
        <Text style={styles.score}>{match.goalsFor}–{match.goalsAgainst} · {match.opponent}</Text>
        {match.linked ? <Body>{t('Enlazado con el archivo de EA')}</Body> : null}
        {match.sourceUrl && matchUrl.test(match.sourceUrl) ? <Button secondary label="Ficha en TransferPlay" onPress={() => { if (match.sourceUrl) void Linking.openURL(match.sourceUrl).catch(() => undefined); }} /> : null}
      </View>) : null}
      {tournamentUrl.test(item.sourceUrl) ? <Button secondary label="Ver torneo en TransferPlay" onPress={() => { void Linking.openURL(item.sourceUrl).catch(() => undefined); }} /> : null}
    </Card>)}
  </>;
}

const styles = StyleSheet.create({
  placement: { fontWeight: '700' },
  titleTotal: { color: podiumDesign[1].color, fontSize: 28, fontWeight: '800', fontVariant: ['tabular-nums'] },
  podiumMark: { width: 42, height: 42, flexShrink: 0, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1 },
  match: { borderTopWidth: 1, borderColor: colors.border, paddingVertical: 10, gap: 6 },
  score: { color: colors.text, fontWeight: '700' },
});

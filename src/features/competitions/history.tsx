import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Body, Button, Card, Heading, Options, Screen } from '@/components/ui';
import { useClub } from '@/features/clubs/club-context';
import { useAuth } from '@/features/auth/auth-context';
import { t, intlLocale, useLanguage } from '@/features/i18n/runtime';
import { useResource } from '@/hooks/use-resource';
import { requireSupabase } from '@/lib/supabase';
import { colors } from '@/theme';
import { ProfileAvatar } from '@/features/avatars/profile-avatar';
import { useProfileAvatars } from '@/features/avatars/use-profile-avatars';
import { rankingAvatarAccounts } from './ranking-avatars';
import { rankGoalkeepers } from './goalkeeper-ranking';
import { ClubTournamentRecord, OfficialResultsSummary } from './tournament-record';
import { ClubAwardsScreen, PlayerAwards } from './club-awards';
import { TwitchPilotCard,twitchPilotEnabled } from '@/features/streaming/twitch-pilot-card';
type Player = {
  player_id: string; name: string; goals: number | null; assists: number | null; matches: number; mvp: number; rating: number | null;
  passes_completed?: number | null; pass_accuracy?: number | null; tackles_attempted?: number | null; tackles_successful?: number | null;
  expulsions?: number | null; minutes_per_goal?: number | null; minutes_per_assist?: number | null;
};
type CallRank = { player_id: string; name: string | null; calls: number; starts: number; bench: number };
type Score = string | number | null;
type Match = { id: string; type: string; at: string; club: { score?: Score; goals?: Score }; opponents: { score?: Score; goals?: Score; details?: { name?: string } }[] };
const matchOutcomes = {
  win: { label: 'Victoria', color: colors.primary },
  loss: { label: 'Derrota', color: colors.danger },
  draw: { label: 'Empate', color: '#F2D478' },
} as const;

function scoreValue(raw: Score | undefined) {
  const value = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\d+$/.test(raw.trim()) ? Number(raw) : NaN;
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

// EA can supply a placeholder such as "-" instead of a player name.
function hasEaPlayerName(player: { name: string | null | undefined }) {
  return typeof player.name === 'string' && !/^[\s\p{Pd}\u2212]*$/u.test(player.name);
}

function SavedMatchRow({ match }: { match: Match }) {
  const opponent = match.opponents?.[0];
  const home = scoreValue(match.club?.score ?? match.club?.goals);
  const away = scoreValue(opponent?.score ?? opponent?.goals);
  const outcome = home === null || away === null ? null : matchOutcomes[home > away ? 'win' : home < away ? 'loss' : 'draw'];
  return <View style={{ gap: 6, paddingVertical: 12, borderTopWidth: 1, borderColor: colors.border }}>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', columnGap: 8 }}>
      <Text style={{ color: colors.primary }}>{t(kinds.find(item => item.value === match.type)?.label ?? 'Partido de EA')}</Text>
      {outcome ? <Text style={{ color: outcome.color, fontSize: 13, fontWeight: '700' }}>{t(outcome.label)}</Text> : null}
    </View>
    <Text style={{ color: colors.muted }}>{date(match.at)}</Text>
    <Text style={{ color: outcome?.color ?? colors.text, fontSize: 17, fontWeight: '700' }}>{home ?? '—'} – {away ?? '—'} · {opponent?.details?.name ?? t('Rival')}</Text>
  </View>;
}
type Goalkeeper = { player_id: string; name: string; keeper_matches: number; saves: number | null; clean_sheets: number | null };

function GoalkeeperTable({ keepers, photo }: { keepers: Goalkeeper[]; photo: (playerId: string) => string | undefined }) {
  const title = t('Porterías a cero y paradas');
  const number = new Intl.NumberFormat(intlLocale());
  const show = (value: number | null) => value == null ? '—' : number.format(value);
  const average = new Intl.NumberFormat(intlLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const rankedKeepers = rankGoalkeepers(keepers);
  return <Card title={title}>
    <Body>{t('Solo se cuentan las porterías a cero que EA acredita a un portero.')}</Body>
    {keepers.length ? <View role="table" accessibilityLabel={title}>
      <View role="row" style={keeperTableStyles.row}>
        <Text role="columnheader" style={[keeperTableStyles.header, keeperTableStyles.player, keeperTableStyles.playerWithAvatar, keeperTableStyles.left]}>{t('Portero')}</Text>
        <Text role="columnheader" accessibilityLabel={t('Porterías a cero')} style={[keeperTableStyles.header, keeperTableStyles.column, keeperTableStyles.center]}>{t('P. a cero')}</Text>
        <Text role="columnheader" style={[keeperTableStyles.header, keeperTableStyles.column, keeperTableStyles.right]}>{t('Paradas')}</Text>
      </View>
      {rankedKeepers.map(keeper => <View role="row" key={keeper.player_id} style={keeperTableStyles.row}>
        <View role="cell" style={[keeperTableStyles.player, keeperTableStyles.playerWithAvatar]}>
          <Text numberOfLines={1} accessibilityLabel={keeper.name} style={[keeperTableStyles.value, keeperTableStyles.left]}>{keeper.name}</Text>
          <Text style={[keeperTableStyles.detail, keeperTableStyles.left]}>{t(keeper.keeper_matches === 1 ? '{{rate}} p.p en {{n}} registro de partido' : '{{rate}} p.p en {{n}} registros de partido', { rate: keeper.savesPerMatch === null ? '—' : average.format(keeper.savesPerMatch), n: keeper.keeper_matches })}</Text>
          <View style={keeperTableStyles.avatar}><ProfileAvatar name={keeper.name} jpeg={photo(keeper.player_id)} size={26} /></View>
        </View>
        <Text role="cell" style={[keeperTableStyles.value, keeperTableStyles.column, keeperTableStyles.number, keeperTableStyles.center]}>{show(keeper.clean_sheets)}</Text>
        <Text role="cell" style={[keeperTableStyles.value, keeperTableStyles.column, keeperTableStyles.number, keeperTableStyles.right]}>{show(keeper.saves)}</Text>
      </View>)}
    </View> : <Body>{t('Todavía no hay registros verificables de porteros.')}</Body>}
  </Card>;
}

const keeperTableStyles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 9, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  header: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  column: { flex: 1, minWidth: 0 },
  player: { flex: 3.1, minWidth: 0 },
  playerWithAvatar: { paddingLeft: 32, position: 'relative' },
  avatar: { position: 'absolute', left: 0, top: 0, bottom: 0, justifyContent: 'center' },
  left: { textAlign: 'left' },
  center: { textAlign: 'center' },
  right: { textAlign: 'right' },
  number: { fontVariant: ['tabular-nums'] },
  value: { color: colors.text, fontWeight: '700' },
  detail: { color: colors.muted, fontSize: 11 },
});

type History = { eaClubId: string | null; since: string | null; totalMatches: number; lastSync: string | null; warning: boolean; active: boolean; players: Player[]; goalkeepers?: Goalkeeper[]; callUps: CallRank[]; matches: Match[]; sources: { id: string; name: string }[] };
const kinds = [{ value: 'all', label: 'Todos los partidos' }, { value: 'friendlyMatch', label: 'Amistosos' }, { value: 'leagueMatch', label: 'Liga de EA' }, { value: 'playoffMatch', label: 'Playoffs de EA' }];
const sections = [
  { value: 'matches', label: 'Partidos' }, { value: 'players', label: 'Jugadores' }, { value: 'goalkeepers', label: 'Porteros' },
] as const;
const metrics = [
  { value: 'goals', label: 'Goleadores' }, { value: 'assists', label: 'Asistentes' }, { value: 'matches', label: 'Participaciones en EA' },
  { value: 'mvp', label: 'MVP' }, { value: 'rating', label: 'Valoración media de EA' },
  { value: 'passes_completed', label: 'Pases completados' },
  { value: 'tackles_attempted', label: 'Entradas intentadas' }, { value: 'expulsions', label: 'Expulsiones' },
] as const;
type Metric = (typeof metrics)[number]['value'];
const advancedMetrics = new Set<Metric>(['passes_completed', 'tackles_attempted', 'expulsions']);
const date = (value: string) => new Date(value).toLocaleString(intlLocale(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export function ClubHistoryScreen() {
  const { view, tab } = useLocalSearchParams<{ view?: string; tab?: string }>();
  return view === 'awards' ? <ClubAwardsScreen /> : <ClubHistoryContent stats={view === 'stats'} initialSection={tab === 'goalkeepers' ? 'goalkeepers' : tab === 'players' ? 'players' : 'matches'} />;
}
function ClubHistoryContent({ stats, initialSection }: { stats: boolean; initialSection: (typeof sections)[number]['value'] }) {
  useLanguage();
  const [section, setSection] = useState<(typeof sections)[number]['value']>(initialSection);
  const { activeClub,currentMembership, roster } = useClub(); const { session, isDemo } = useAuth();
  const clubId = activeClub?.id;
  const [source, setSource] = useState(''); const [kind, setKind] = useState('all'); const [offset, setOffset] = useState(0); const [metric, setMetric] = useState<Metric>('goals');
  const load = useCallback(async () => {
    if (!clubId) return null;
    const { data, error } = await requireSupabase().rpc('read_ea_club_history', { p_club_id: clubId, p_offset: offset, ...(source ? { p_ea_club_id: source } : {}), ...(kind !== 'all' ? { p_match_type: kind } : {}) });
    if (error) throw error; return data as History | null;
  }, [clubId, source, kind, offset]);
  const result = useResource(`ea-history:${session?.user.id}:${clubId}:${source}:${kind}:${offset}`, load, Boolean(clubId && session && !isDemo));
  const reload = result.reload;
  useFocusEffect(useCallback(() => { reload(); }, [reload]));
  useFocusEffect(useCallback(() => { setSection(initialSection); }, [initialSection]));
  useEffect(() => { const timer = setInterval(reload, 60000); return () => clearInterval(timer); }, [reload]);
  const data = result.data;
  const advanced = advancedMetrics.has(metric);
  const contributionMetric = metric === 'goals' || metric === 'assists';
  const positiveOnly = contributionMetric || metric === 'expulsions';
  const identifiedPlayers = (data?.players ?? []).filter(hasEaPlayerName);
  const ranked = identifiedPlayers.filter(player => {
    const value = player[metric];
    if (positiveOnly) return typeof value === 'number' && Number.isFinite(value) && value > 0;
    return !advanced || Number.isFinite(value);
  }).sort((a, b) => (b[metric] ?? -1) - (a[metric] ?? -1) || a.name.localeCompare(b.name));
  const keepers = (data?.goalkeepers ?? []).filter(hasEaPlayerName);
  const avatarAccounts = rankingAvatarAccounts(clubId, roster,
    !stats || section !== 'matches' ? [...identifiedPlayers, ...keepers] : [],
    !stats ? (data?.callUps ?? []).slice(0, 50).map(player => player.player_id) : []);
  const avatars = useProfileAvatars(!isDemo ? session?.user.id : undefined, `club-statistics:${clubId ?? ''}`, avatarAccounts.userIds);
  const photo = (playerId: string, local = false) => {
    const accountId = (local ? avatarAccounts.local : avatarAccounts.ea).get(playerId);
    return accountId ? avatars.data?.[accountId] : undefined;
  };
  const locale = intlLocale();
  const numberFormat = new Intl.NumberFormat(locale);
  const percentFormat = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 2 });
  const displayMetric = (value: number | null | undefined) => value == null ? '—' : advanced ? numberFormat.format(value) : value;
  const formatMinutes = (value: number | null | undefined) => value == null ? '—' : numberFormat.format(value);
  const displayAccuracy = (accuracy: Player['pass_accuracy']) =>
    typeof accuracy === 'number' && Number.isFinite(accuracy) ? percentFormat.format(accuracy / 100) : '—';
  const emptyRanking = metric === 'expulsions' && identifiedPlayers.some(player => player.expulsions === 0)
    ? 'No hay expulsiones registradas en los partidos seleccionados.'
    : contributionMetric && data?.players.length ? 'No hay jugadores con registros en esta clasificación para los partidos seleccionados.'
      : advanced ? 'EA no devolvió datos para esta estadística en los partidos seleccionados.'
      : 'Los primeros jugadores aparecerán cuando se registren nuevos partidos desde la vinculación.';
  return <Screen><Heading title={t(stats ? 'Estadísticas' : 'Histórico del club')} subtitle={activeClub?.name ?? ''} />
    {stats && !isDemo && clubId && session && twitchPilotEnabled(clubId) ? <TwitchPilotCard key={clubId+':'+session.user.id} clubId={clubId} userId={session.user.id} canLink={currentMembership?.role==='admin'} /> : null}
    {stats ? <Options asTabs fitTabs value={section} options={sections} onChange={setSection} /> : null}
    <Body>{t('Incluye todos los partidos recogidos de EA: liga, playoffs y amistosos, también Relámpagos sin comunidad.')}</Body>
    {isDemo ? <Body>{t('El histórico real está disponible en tu club al iniciar sesión.')}</Body> : null}
    {result.error ? <Card><Body>{t('No se pudo cargar el histórico.')}</Body><Button label="Reintentar" onPress={reload} /></Card> : null}
    {result.isLoading && !data ? <Body>{t('Cargando histórico…')}</Body> : null}
    {data ? <>
      {data.sources.length > 1 ? <Options value={source || data.eaClubId || ''} options={data.sources.map(item => ({ value: item.id, label: `${item.name} · ${item.id}` }))} onChange={value => { setSource(value); setOffset(0); }} /> : null}
      {!stats && clubId && session ? <ClubTournamentRecord key={`${clubId}:${source || data.eaClubId || ''}`} clubId={clubId} accountId={session.user.id} {...(data.eaClubId ? { eaClubId: data.eaClubId } : {})} /> : null}
      {stats && section === 'matches' && clubId && session && !isDemo ? <OfficialResultsSummary clubId={clubId} accountId={session.user.id} {...(data.eaClubId ? { eaClubId: data.eaClubId } : {})} /> : null}
      {!stats || section === 'matches' ? <Card title={t('Desde la vinculación')}><Body>{data.since ? date(data.since) : t('Todavía no hay un club de EA vinculado.')}</Body>
        <Body>{t('Partidos guardados: {{n}}', { n: data.totalMatches })}</Body>
        <Body>{data.lastSync ? t('Última sincronización: {{date}}', { date: date(data.lastSync) }) : t('Esperando la primera recogida automática.')}</Body>
        {!data.active && data.since ? <Body>{t('Vinculación cerrada. El histórico guardado se conserva.')}</Body> : null}
        {data.warning ? <Text style={{ color: colors.danger }}>{t('La recogida pudo estar incompleta en algún período. No podemos reconstruir partidos que EA ya no devuelve.')}</Text> : null}
      </Card> : null}
      <Options value={kind} options={kinds.map(item => ({ ...item, label: t(item.label) }))} onChange={value => { setKind(value); setOffset(0); }} />
      {!stats || section === 'players' ? <Card title={t('Clasificaciones históricas')}><Options value={metric} options={metrics.map(item => ({ ...item, label: t(item.label) }))} onChange={setMetric} />
        {!ranked.length ? <Body>{t(emptyRanking)}</Body> : null}
        {ranked.slice(0, 50).map((player, index) => (
          <View key={player.player_id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: 1, borderColor: colors.border, paddingVertical: 12 }}>
            <Text style={{ color: colors.muted, width: 20 }}>{index + 1}</Text>
            <ProfileAvatar name={player.name} jpeg={photo(player.player_id)} size={34} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ color: colors.text, fontWeight: '700' }}>{player.name}</Text>
              <Text style={{ color: colors.muted, fontSize: 12 }}>{t('{{n}} registros de partido', { n: player.matches })}</Text>
              {metric === 'passes_completed' ? <Text style={{ color: colors.muted, fontSize: 12 }}>{t('Acierto en pases')}: {displayAccuracy(player.pass_accuracy)}</Text> : null}
              {metric === 'tackles_attempted' ? <Text style={{ color: colors.muted, fontSize: 12 }}>{t('Entradas con éxito')}: {displayMetric(player.tackles_successful)}</Text> : null}
              {metric === 'goals' || metric === 'assists' ? <Text style={{ color: colors.muted, fontSize: 12 }}>{t(metric === 'goals' ? 'Minutos por gol' : 'Minutos por asistencia')}: {formatMinutes(metric === 'goals' ? player.minutes_per_goal : player.minutes_per_assist)}</Text> : null}
            </View>
            <Text style={{ color: colors.primary, fontSize: 23, fontWeight: '800' }}>{displayMetric(player[metric])}</Text>
          </View>
        ))}
      </Card> : null}
      {stats && section === 'goalkeepers' ? <GoalkeeperTable keepers={keepers} photo={photo} /> : null}
      {!stats ? <Card title={t('Convocados en ConvoSquad')}><Body>{t('Según los once y suplentes de alineaciones publicadas en convocatorias finalizadas. Son registros distintos de los partidos de EA.')}</Body>
        {!data.callUps.length ? <Body>{t('Todavía no hay convocatorias finalizadas con alineación publicada en este período.')}</Body> : null}
        {data.callUps.slice(0, 50).map(player => <View key={player.player_id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 }}><ProfileAvatar name={player.name ?? t('Jugador retirado')} jpeg={photo(player.player_id, true)} size={34} /><View style={{ flex: 1, minWidth: 0, gap: 5 }}><Text style={{ color: colors.text, fontWeight: '700' }}>{player.name ?? t('Jugador retirado')}</Text><Body>{t('{{calls}} convocatorias · {{starts}} como titular · {{bench}} como suplente', player)}</Body></View></View>)}
      </Card> : null}
      {!stats || section === 'matches' ? <Card title={t('Partidos guardados')}><Body>{t('Marcadores publicados por EA. Los abandonos pueden alterar el resultado; los datos originales se conservan.')}</Body>
        {data.matches.map(match => <SavedMatchRow key={match.id} match={match} />)}
        {offset > 0 ? <Button secondary label="Anterior" onPress={() => setOffset(value => Math.max(0, value - 50))} /> : null}
        {offset + data.matches.length < data.totalMatches ? <Button secondary label="Siguiente" onPress={() => setOffset(value => value + 50)} /> : null}
      </Card> : null}
    </> : null}
    {stats && section === 'players' && clubId && session && !isDemo ? <PlayerAwards clubId={clubId} accountId={session.user.id} /> : null}
  </Screen>;
}

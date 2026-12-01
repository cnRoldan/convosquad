import { router } from 'expo-router';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Body, Button, Card, Heading, Options, Screen, styles as uiStyles } from '@/components/ui';
import { IconButton } from '@/components/icon-button';
import { NavigationIcon } from '@/components/navigation-icon';
import { colors } from '@/theme';
import { intlLocale, t, useLanguage } from '@/features/i18n/runtime';
import example from './example.json';
import { EaIdentity, type EaMetadata } from './ea-identity';
import { TeamBadge, TeamBadgeRetryContext } from './team-badge';
import { calendarGroups, fixturesForPeriod, validFixtureTimeZone } from './model';
import { RelaysSection } from './relays';
import { useAuth } from '@/features/auth/auth-context';
import type { Competition, CompetitionData, Fixture, Period, Standing } from './model';

const sample = example as CompetitionData;
const periods: { key: Period; label: string }[] = [
  { key: 'today', label: 'Hoy' }, { key: 'next', label: 'Próxima jornada' },
  { key: 'week', label: 'Próxima semana' }, { key: 'all', label: 'Calendario' },
];
const periodHeadings = {today:'Jornada de hoy',next:'Próxima jornada',week:'Próxima semana',all:'Calendario'} as const;
function formatDate(value: string, timeZone: string | undefined, time = false) {
  return new Intl.DateTimeFormat(intlLocale(), { timeZone, ...(time ? { hour: '2-digit', minute: '2-digit' } : { weekday: 'short', day: 'numeric', month: 'short' }) }).format(new Date(value));
}
function Tabs<T extends string>({ items, value, select }: { items: { key: T; label: string }[]; value: T; select: (key: T) => void }) {
  return <Options asTabs options={items.map(item => ({ value: item.key, label: item.label }))} value={value} onChange={select} />;
}
function FixtureCard({ match, timeZone, onAction, actionLabel = "Ver rival" }: { match: Fixture; timeZone: string | undefined; onAction?: () => void; actionLabel?: string }) {
  return <Card>
    <View style={styles.row} testID="fixture-heading">
      <Text style={[styles.eyebrow, styles.fixtureTitle]}>{match.league ?? match.tournament ?? 'VPG'}</Text>
      {match.community?.trim() ? <Text style={styles.fixtureCommunity}>{match.community.trim()}</Text> : null}
      {match.round != null ? <Text style={styles.pill}>{t('Jornada {{n}}', { n: match.round })}</Text> : null}
    </View>
    <Text style={styles.muted}>{formatDate(match.date, timeZone)} · {timeZone ? t('Hora del club: {{zone}}', { zone: timeZone }) : t('Tu hora local')}</Text>
    <View style={styles.matchup}>
      <View style={styles.team}><TeamBadge name={match.home} logoUrl={match.homeLogoUrl} size={42} /><Text style={styles.teamName}>{match.home}</Text></View>
      <View style={{ alignItems: 'center' }}><Text style={styles.score}>{match.status === 'complete' ? `${match.homeScore ?? '–'} – ${match.awayScore ?? '–'}` : formatDate(match.date, timeZone, true)}</Text><Text style={styles.muted}>{t(match.status === 'complete' ? 'Finalizado' : 'Programado')}</Text></View>
      <View style={styles.team}><TeamBadge name={match.away} logoUrl={match.awayLogoUrl} size={42} /><Text style={styles.teamName}>{match.away}</Text></View>
    </View>
    {onAction ? <Button secondary label={actionLabel} onPress={onAction} /> : null}
  </Card>;
}
function formatGoalDifference(goalsFor: number, goalsAgainst: number): string {
  if (!Number.isSafeInteger(goalsFor) || !Number.isSafeInteger(goalsAgainst) || goalsFor < 0 || goalsAgainst < 0) return '—';
  const difference = goalsFor - goalsAgainst;
  return difference > 0 ? `+${difference}` : difference < 0 ? `−${Math.abs(difference)}` : '0';
}

function Standings({ competition, teamSlug, ownLogo, onRival }: { competition: Competition; teamSlug: string; ownLogo?: string | null | undefined; onRival: (row: Standing) => void }) {
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 370;
  const [metricsWidth, setMetricsWidth] = useState(0);
  const metricsScroll = useRef<ScrollView>(null);
  const headerHeight = Math.ceil(44 * Math.max(1, fontScale));
  const rowHeight = Math.ceil(58 * Math.max(1, fontScale));
  if (competition.tableError) return <Body>{t('La clasificación no está disponible. Prueba a actualizar.')}</Body>;
  if (!competition.table.length) return <Body>{t('VPG aún no ha publicado la clasificación.')}</Body>;
  const columns: { key: keyof Standing | 'difference'; label: string }[] = [
    { key: 'played', label: 'PJ' }, { key: 'wins', label: 'V' }, { key: 'draws', label: 'E' }, { key: 'losses', label: 'D' },
    { key: 'goalsFor', label: 'GF' }, { key: 'goalsAgainst', label: 'GC' }, { key: 'difference', label: 'DG' },
  ];
  // Both header and data use the same widths, even when the viewport is wider than the columns.
  const minimumCellWidth = Math.ceil((compact ? 42 : 45) * Math.max(1, fontScale));
  const cellWidth = Math.max(minimumCellWidth, metricsWidth / columns.length);
  const hasHiddenColumns = metricsWidth > 0 && metricsWidth < columns.length * minimumCellWidth;
  return <View>
    <View style={[styles.row, { marginBottom: 10 }]}>
      <Text style={[styles.muted, { flex: 1 }]}>{t('Desliza las estadísticas para ver todas las columnas.')}</Text>
      {hasHiddenColumns ? <IconButton icon="forward" label={t('Ir a diferencia de goles')} variant="plain"
        onPress={() => metricsScroll.current?.scrollToEnd({ animated: true })} /> : null}
    </View>
    <View style={styles.table}>
      <View style={{ width: compact ? 155 : 192 }}>
        <View testID="standings-fixed-header" style={[styles.tableHeader, styles.fixedRow, { height: headerHeight }]}>
          <Text style={styles.rank}>#</Text><View style={styles.crestSpace} /><Text style={[styles.muted, styles.tableName]}>{t('Equipo')}</Text>
          <Text style={[styles.points, styles.muted]}>{t('Pts')}</Text>
        </View>
        {competition.table.map(row => {
          const own = row.slug === teamSlug;
          const content = <>
            <Text style={styles.rank}>{row.rank}</Text>
            <TeamBadge name={row.name} logoUrl={row.logoUrl ?? (own ? ownLogo : undefined)} size={22} />
            <View style={styles.tableName}>
              <Text numberOfLines={2} style={[styles.teamLabel, own && styles.link]}>{row.name}</Text>
              {own ? <Text numberOfLines={1} style={styles.ownLabel}>{t('Tu club')}</Text> : null}
            </View>
            <Text style={[styles.points, styles.link]}>{row.points}</Text>
          </>;
          const rowStyle = [styles.tableRow, styles.fixedRow, { height: rowHeight }, own && styles.ownRow];
          return own ? <View key={row.slug} testID={`standings-fixed-${row.slug}`} style={rowStyle}>{content}</View>
            : <Pressable key={row.slug} testID={`standings-fixed-${row.slug}`} accessibilityRole="button" accessibilityLabel={t('Ver equipo: {{name}}', { name: row.name })}
                onPress={() => onRival(row)} style={rowStyle}>{content}</Pressable>;
        })}
      </View>
      <ScrollView ref={metricsScroll} testID="standings-scroll" horizontal style={styles.tableScroll} onLayout={event => setMetricsWidth(event.nativeEvent.layout.width)} showsHorizontalScrollIndicator accessibilityLabel={t('Estadísticas de la clasificación')}>
        <View style={{ width: columns.length * cellWidth }}>
          <View testID="standings-metrics-header" style={[styles.tableHeader, styles.metricsRow, { height: headerHeight }]}>
            {columns.map(col => <Text key={col.key} style={[styles.cell, { width: cellWidth }]}>{t(col.label)}</Text>)}
          </View>
          {competition.table.map(row => <View key={row.slug} testID={`standings-metrics-${row.slug}`} style={[styles.tableRow, styles.metricsRow, { height: rowHeight }, row.slug === teamSlug && styles.ownRow]}>{columns.map(col =>
            <Text key={col.key} style={[styles.cell, { width: cellWidth }]}>{col.key === 'difference' ? formatGoalDifference(row.goalsFor, row.goalsAgainst) : row[col.key] ?? '—'}</Text>)}</View>)}
        </View>
      </ScrollView>
    </View>
    <Text style={[styles.muted, { marginTop: 10 }]}>{t('PJ: partidos · V: victorias · E: empates · D: derrotas · GF/GC: goles a favor/en contra · DG: diferencia · Pts: puntos')}</Text>
  </View>;
}

const subscribeHydration = () => () => undefined;
type ScreenProps = { scope: string; clubName: string; clubId?: string | undefined; clubTimeZone?: string | undefined; preview?: boolean; teamSlug?: string | undefined; exampleMode?: boolean; eaName?: string; eaId?: string; eaMetadata?: EaMetadata | undefined; sourceNotice?: string; discoveryNotice?: string | undefined; discoveryCanRetry?: boolean; discovering?: boolean; onDiscover?: () => void; onChangeEa?: () => void };
export function CompetitionsScreen(props: ScreenProps) {
  const hydrated = useSyncExternalStore(subscribeHydration, () => true, () => false);
  // Local dates and times must be rendered on the device, not frozen into the static web export.
  if (!hydrated) return <Screen><ActivityIndicator color={colors.primary} /></Screen>;
  return <CompetitionsContent key={props.scope} {...props} />;
}
function CompetitionsContent({ scope, clubName, clubId, clubTimeZone, preview = false, teamSlug, exampleMode = false, eaName, eaId, eaMetadata, sourceNotice, discoveryNotice, discoveryCanRetry = false, discovering = false, onDiscover, onChangeEa }: ScreenProps) {
  useLanguage();
  const [state, setState] = useState<{ slug: string; data?: CompetitionData; error?: string; revision: number } | null>(null);
  const [reload, setReload] = useState(0);
  const [showEaDetails, setShowEaDetails] = useState(false);
  const [period, setPeriod] = useState<Period>('today');
  const [section, setSection] = useState<'day' | 'leagues' | 'relays'>('day');
  const [leagueKey, setLeagueKey] = useState<string | null>(null);
  const [leagueTab, setLeagueTab] = useState<'table' | 'matches'>('table');
  const [rival, setRival] = useState<{ name: string; slug: string; leagueKey: string | null; logoUrl?: string | null | undefined } | null>(null);
  const slug = teamSlug ?? null;
  const { session } = useAuth();
  const accessToken = session?.access_token;
  useEffect(() => {
    if (!slug || exampleMode || !clubId || !accessToken) return;
    const controller = new AbortController();
    const base = Platform.OS === 'web' ? '' : 'https://convosquad.com';
    const timer = setTimeout(() => controller.abort(), 25000);
    fetch(`${base}/.netlify/functions/vpg?team=${encodeURIComponent(slug)}&club=${encodeURIComponent(clubId)}`, { headers: { Authorization: `Bearer ${accessToken}` }, signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error(response.status === 404 ? 'not-found' : [401, 403].includes(response.status) ? 'access-denied' : 'unavailable');
      const data = await response.json() as CompetitionData;
      if (!data.team || !Array.isArray(data.competitions) || !Array.isArray(data.matches)) throw new Error('unavailable');
      if (!controller.signal.aborted) setState({ slug, data, revision: reload });
    }).catch(error => {
      if (cancelled) return;
      setState(previous => ({ slug, ...(error.message !== 'access-denied' && previous?.slug === slug && previous.data ? { data: previous.data } : {}), revision: reload, error: error.message === 'not-found' ? 'No se encontró ese equipo en VPG.' : 'No se pudo actualizar VPG. Inténtalo de nuevo.' }));
    }).finally(() => clearTimeout(timer));
    let cancelled = false;
    return () => { cancelled = true; clearTimeout(timer); controller.abort(); };
  }, [slug, exampleMode, clubId, accessToken, reload]);
  // VPG refreshes here; EA history is collected independently on the server.
  useEffect(() => {
    if (!slug || exampleMode || !clubId || !accessToken) return;
    const timer = setInterval(() => setReload(n => n + 1), 300000);
    return () => clearInterval(timer);
  }, [slug, exampleMode, clubId, accessToken]);
  const live = state?.slug === slug ? state : null;
  const data = exampleMode ? sample : live?.data;
  const competition = data?.competitions.find(item => item.key === leagueKey);
  const rivalLeague = data?.competitions.find(item => item.key === rival?.leagueKey);
  const rivalRow = rivalLeague?.table.find(row => row.slug === rival?.slug);
  const loading = discovering || (!exampleMode && Boolean(slug) && (!live || live.revision !== reload));
  function refresh() { if (!loading) { onDiscover?.(); setReload(n => n + 1); } }
  function showRival(match: Fixture) {
    const ownHome = match.homeSlug === data?.team.slug;
    setRival({ name: ownHome ? match.away : match.home, slug: ownHome ? match.awaySlug : match.homeSlug,
      leagueKey: match.leagueSlug ? `${match.leagueSlug}:${match.season}` : null, logoUrl: ownHome ? match.awayLogoUrl : match.homeLogoUrl });
  }
  const now = new Date();
  const timeZone = validFixtureTimeZone(clubTimeZone);
  const dayMatches = data ? fixturesForPeriod(data.matches, period, now, timeZone) : [];
  const renderMatch = (match: Fixture) => <FixtureCard key={match.id} timeZone={timeZone} match={match} onAction={() => showRival(match)} />;
  function goToCompetition(match: Fixture) {
    const key = match.leagueSlug ? `${match.leagueSlug}:${match.season}` : null;
    if (!key || !data?.competitions.some(item => item.key === key)) return;
    setLeagueKey(key); setLeagueTab('table'); setRival(null);
  }
  const back = () => { if (rival) setRival(null); else setLeagueKey(null); };
  return <TeamBadgeRetryContext.Provider value={reload}><Screen key={`${leagueKey ?? 'home'}:${rival?.slug ?? ''}`} footer={preview ? <View style={styles.previewNav}>{(['house', 'shirt', 'user-round-check', 'trophy', 'sparkles'] as const).map((name, index) => <View key={name} style={styles.previewNavItem}><NavigationIcon name={name} color={index === 3 ? colors.primary : colors.muted} /><Text style={{ color: index === 3 ? colors.primary : colors.muted, fontSize: 10 }}>{t(['Inicio', 'Plantilla', 'Convocatoria', 'Competiciones', 'Analista'][index]!)}</Text></View>)}</View> : undefined} onRefresh={!exampleMode ? refresh : undefined} refreshing={loading} webPullToRefresh={!exampleMode}>
    <Heading title={t(rival ? 'El rival' : competition ? competition.name : 'Competiciones')} subtitle={data?.team.name ?? clubName}
      leading={competition || rival ? <IconButton icon="back" label={t('Volver')} onPress={back} variant="plain" /> : undefined} />
    {preview ? <Card title={t('VISTA PREVIA')}><Body>{t(exampleMode ? 'Ejemplo con datos de VPG guardados el 28/11/2026. No es una conexión a tu club.' : 'Esta demostración no modifica la vinculación de ningún club.')}</Body></Card> : null}
    {discoveryNotice ? <Card><Body>{t(discoveryNotice)}</Body>{discoveryCanRetry && !loading ? <Button secondary label="Reintentar" onPress={refresh} /> : null}</Card> : null}
    {!exampleMode && live?.error ? <Card><Text accessibilityRole="alert" style={styles.error}>{t(live.error)}</Text>{data ? <Body>{t('Se muestran los últimos datos cargados; pueden estar desactualizados.')}</Body> : null}<Button label="Reintentar" onPress={() => setReload(n => n + 1)} /></Card> : null}
    {data && rival ? <>
      <Card><View style={styles.row}><TeamBadge name={rival.name} logoUrl={rival.logoUrl ?? rivalRow?.logoUrl} size={48} /><Text style={[styles.rivalName, { flex: 1 }]}>{rival.name}</Text></View><Body>{rivalLeague?.name ?? 'VPG'}</Body>
        {rivalRow ? <View style={styles.metrics}>{[[`${rivalRow.rank}.º`, 'Posición'], [rivalRow.points, 'Puntos'], [rivalRow.played, 'Partidos']].map(([value, label]) => <View key={label} style={styles.metric}><Text style={styles.metricValue}>{value}</Text><Text style={styles.muted}>{t(String(label))}</Text></View>)}</View> : <Body>{t('No hay clasificación disponible para este equipo.')}</Body>}
      </Card>
      <Button secondary label="Ver equipo en VPG" onPress={() => { void Linking.openURL(`https://virtualprogaming.com/team/${encodeURIComponent(rival.slug)}`); }} />
      <Card title={t('Partidos contra nuestro club')}><Body>{t('Solo se muestran los enfrentamientos incluidos en el calendario consultado.')}</Body></Card>
      {data.matches.filter(match => match.homeSlug === rival.slug || match.awaySlug === rival.slug).sort((a, b) => Date.parse(b.date) - Date.parse(a.date)).map(match => {
        const hasLeague = data.competitions.some(item => item.key === `${match.leagueSlug}:${match.season}`);
        return <FixtureCard key={match.id} timeZone={timeZone} match={match} actionLabel="Ver competición" {...(hasLeague ? { onAction: () => goToCompetition(match) } : {})} />;
      })}
    </> : data && competition ? <>
      <Body>{competition.community} · {t('Temporada {{n}}', { n: competition.season ?? '—' })}</Body>
      <Tabs items={[{ key: 'table', label: 'Clasificación' }, { key: 'matches', label: 'Partidos' }]} value={leagueTab} select={setLeagueTab} />
      {leagueTab === 'table' ? <Standings competition={competition} teamSlug={data.team.slug} ownLogo={data.team.logoUrl} onRival={row => setRival({ name: row.name, slug: row.slug, leagueKey: competition.key, logoUrl: row.logoUrl })} /> : fixturesForPeriod(data.matches.filter(match => `${match.leagueSlug}:${match.season}` === competition.key), 'all').map(renderMatch)}
      <Button label="Ver competición en VPG" secondary onPress={() => { void Linking.openURL(`https://virtualprogaming.com/league/${competition.slug}`); }} />
    </> : <>
      <Tabs items={[{ key: 'day', label: 'Jornada' }, { key: 'leagues', label: 'VPG' }, { key: 'relays', label: 'Relámpagos' }]} value={section} select={setSection} />
      {section === 'day' ? <>
        <Tabs items={periods} value={period} select={setPeriod} />
        <Text accessibilityRole="header" style={uiStyles.cardTitle}>{t(periodHeadings[period])}</Text>
        {data && !dayMatches.length ? <Body>{t(period === 'today' ? 'No hay partidos para hoy.' : 'No hay partidos en este período')}</Body> : null}
        {period === 'all' ? calendarGroups(dayMatches).map(group => <View key={group.round ?? 'unknown'} style={{ gap: 12 }}>
          <Text accessibilityRole="header" style={uiStyles.cardTitle}>{group.round === null ? t('Sin número de jornada') : t('Jornada {{n}}', { n: group.round })}</Text>
          {group.fixtures.map(renderMatch)}
        </View>) : dayMatches.map(renderMatch)}
      </> : section === 'relays' ? <RelaysSection scope={scope} clubId={clubId} eaId={eaId} revision={reload} timeZone={timeZone} /> : <>
        <Text style={uiStyles.cardTitle}>{t('Ligas de tu club')}</Text><Body>{t('Competiciones encontradas en los partidos publicados por VPG. Se vuelven a consultar al actualizar.')}</Body>
        {data && !data.competitions.length ? <Body>{t('No se encontraron ligas en el calendario consultado.')}</Body> : null}
        {data?.competitions.map(item => {
          const own = item.table.find(row => row.slug === data.team.slug);
          return <Card key={item.key} title={item.name}>
            <Body>{item.community} · {t('Temporada {{n}}', { n: item.season ?? '—' })}</Body>
            {own ? <Text style={styles.link}>{t('{{rank}}.º puesto · {{points}} puntos', { rank: own.rank, points: own.points })}</Text> : null}
            <Button secondary label="Ver clasificación" accessibilityLabel={`${t('Ver clasificación')}: ${item.name}`} onPress={() => { setLeagueKey(item.key); setLeagueTab('table'); }} />
          </Card>;
        })}
      </>}
      <Text style={styles.muted}>{data ? t('Datos de VPG · {{date}}', { date: new Date(data.fetchedAt).toLocaleString(intlLocale()) }) : t('Consulta las ligas y partidos de tu equipo.')}</Text>
      {preview && eaName ? <Card>
        <Button secondary label="Club de EA vinculado" expanded={showEaDetails} onPress={() => setShowEaDetails(value => !value)} />
        {!showEaDetails ? <View style={styles.row}><Text style={[styles.muted, { flex: 1 }]}>{eaName}</Text>{eaId ? <Text style={styles.muted}>ID {eaId}</Text> : null}</View> : <>
          {eaId ? <EaIdentity name={eaName} id={eaId} metadata={eaMetadata} /> : null}
          {!preview ? <Body>{t('La vinculación está compartida con los miembros del club.')}</Body> : null}
          {sourceNotice ? <Body>{t(sourceNotice)}</Body> : null}
          {onChangeEa ? <Button secondary label="Cambiar club de EA" onPress={onChangeEa} /> : null}
        </>}
      </Card> : null}
      {!preview ? <Button secondary label="Consultar convocatoria" onPress={() => router.push('/call-up')} /> : null}
    </>}
    {data && data.limited ? <Body>{t('VPG devuelve una ventana limitada de partidos. Esta vista puede no incluir todas las competiciones históricas.')}</Body> : null}
    {slug ? <Text style={styles.muted}>{t('Fuente de las competiciones: Virtual Pro Gaming.')}</Text> : null}

  </Screen></TeamBadgeRetryContext.Provider>;
}
const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  fixtureTitle: { flex: 1, minWidth: 0 },
  fixtureCommunity: { color: colors.muted, fontSize: 11, fontWeight: '700', flexShrink: 1, maxWidth: '38%', textAlign: 'right' },
  eyebrow: { color: colors.primary, fontSize: 11, letterSpacing: 1, fontWeight: '700' },
  muted: { color: colors.muted, fontSize: 12, lineHeight: 19 }, link: { color: colors.primary, fontWeight: '700' },
  error: { color: colors.danger, fontSize: 14 },
  pill: { color: colors.muted, fontSize: 11, padding: 5, borderRadius: 6, backgroundColor: colors.background },
  matchup: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6, paddingVertical: 8 },
  team: { flex: 1, alignItems: 'center', gap: 10 }, teamName: { fontSize: 12, fontWeight: '800', color: colors.text, textAlign: 'center' },
  score: { color: colors.text, fontSize: 24, fontWeight: '800' },
  rivalName: { color: colors.text, fontSize: 20, fontWeight: '800' },
  metrics: { flexDirection: 'row', gap: 8 }, metric: { flex: 1, alignItems: 'center', padding: 12, borderRadius: 12, backgroundColor: colors.background }, metricValue: { color: colors.text, fontSize: 24, fontWeight: '800' },
  table: { flexDirection: 'row', borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: colors.border },
  tableHeader: { backgroundColor: colors.surface, justifyContent: 'flex-start' },
  tableRow: { flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, borderColor: colors.border },
  tableName: { flex: 1, minWidth: 0 }, teamLabel: { color: colors.text, fontSize: 12, fontWeight: '700' },
  fixedRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: 5, paddingHorizontal: 8, borderRightWidth: 1, borderColor: colors.border },
  tableScroll: { flex: 1, minWidth: 0, backgroundColor: colors.background },
  metricsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start' },
  crestSpace: { width: 22, flexShrink: 0 },
  rank: { width: 17, color: colors.muted, fontSize: 11 }, points: { width: 29, textAlign: 'right', fontSize: 12 },
  ownLabel: { color: colors.primary, fontSize: 10, fontWeight: '700' },
  cell: { flexShrink: 0, textAlign: 'center', fontVariant: ['tabular-nums'], color: colors.text, fontSize: 12 },
  ownRow: { backgroundColor: '#243C24' },
  previewNav: { flexDirection: 'row', paddingVertical: 16, borderTopWidth: 1, borderColor: colors.border, marginTop: 10 }, previewNavItem: { flex: 1, alignItems: 'center', gap: 5 },
});

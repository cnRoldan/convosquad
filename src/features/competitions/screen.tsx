import { router } from 'expo-router';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Body, Button, Card, Heading, Screen } from '@/components/ui';
import { NavigationIcon } from '@/components/navigation-icon';
import { colors } from '@/theme';
import { intlLocale, t, useLanguage } from '@/features/i18n/runtime';
import example from './example.json';
import { EaIdentity, type EaMetadata } from './ea-identity';
import { TeamBadge } from './team-badge';
import { fixturesForPeriod } from './model';
import type { Competition, CompetitionData, Fixture, Period, Standing } from './model';

const sample = example as CompetitionData;
const periods: { key: Period; label: string }[] = [{ key: 'today', label: 'Hoy' }, { key: 'week', label: 'Esta semana' }, { key: 'all', label: 'Calendario' }];
function formatDate(value: string, time = false) {
  return new Intl.DateTimeFormat(intlLocale(), time ? { hour: '2-digit', minute: '2-digit' } : { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(value));
}
function Tabs<T extends string>({ items, value, select }: { items: { key: T; label: string }[]; value: T; select: (key: T) => void }) {
  return <View accessibilityRole="tablist" style={styles.tabs}>{items.map(item => <Pressable key={item.key} accessibilityRole="tab" aria-selected={value === item.key} accessibilityState={{ selected: value === item.key }} onPress={() => select(item.key)} style={[styles.tab, value === item.key && styles.selectedTab]}><Text style={[styles.tabText, value === item.key && { color: colors.background }]}>{t(item.label)}</Text></Pressable>)}</View>;
}
function FixtureCard({ match, onAction, actionLabel = "Ver rival" }: { match: Fixture; onAction?: () => void; actionLabel?: string }) {
  return <View style={styles.fixture}>
    <View style={styles.row}><Text style={[styles.eyebrow, { flex: 1 }]}>{match.league ?? match.tournament ?? 'VPG'}</Text>{match.round != null ? <Text style={styles.pill}>{t('Jornada {{n}}', { n: match.round })}</Text> : null}</View>
    <Text style={styles.muted}>{formatDate(match.date)} · {t('Tu hora local')}</Text>
    <View style={styles.matchup}>
      <View style={styles.team}><TeamBadge name={match.home} logoUrl={match.homeLogoUrl} size={42} /><Text style={styles.teamName}>{match.home}</Text></View>
      <View style={{ alignItems: 'center' }}><Text style={styles.score}>{match.status === 'complete' ? `${match.homeScore ?? '–'} – ${match.awayScore ?? '–'}` : formatDate(match.date, true)}</Text><Text style={styles.muted}>{t(match.status === 'complete' ? 'Finalizado' : 'Programado')}</Text></View>
      <View style={styles.team}><TeamBadge name={match.away} logoUrl={match.awayLogoUrl} size={42} /><Text style={styles.teamName}>{match.away}</Text></View>
    </View>
    {onAction ? <Pressable accessibilityRole="button" onPress={onAction} style={styles.cardLink}><Text style={styles.link}>{t(actionLabel)} →</Text></Pressable> : null}
  </View>;
}
function Standings({ competition, teamSlug, ownLogo, onRival }: { competition: Competition; teamSlug: string; ownLogo?: string | null | undefined; onRival: (row: Standing) => void }) {
  const compact = useWindowDimensions().width < 370;
  if (competition.tableError) return <Body>{t('La clasificación no está disponible. Prueba a actualizar.')}</Body>;
  if (!competition.table.length) return <Body>{t('VPG aún no ha publicado la clasificación.')}</Body>;
  const columns: { key: keyof Standing | 'difference'; label: string }[] = [
    { key: 'played', label: 'PJ' }, { key: 'wins', label: 'V' }, { key: 'draws', label: 'E' }, { key: 'losses', label: 'D' },
    { key: 'goalsFor', label: 'GF' }, { key: 'goalsAgainst', label: 'GC' }, { key: 'difference', label: 'DG' },
  ];
  return <View>
    <Text style={[styles.muted, { marginBottom: 10 }]}>{t('Desliza las estadísticas para ver todas las columnas.')}</Text>
    <View style={styles.table}>
      <View style={{ width: compact ? 155 : 192 }}>
        <View style={[styles.tableHeader, styles.fixedRow]}>
          <Text style={styles.rank}>#</Text><Text style={[styles.muted, styles.tableName]}>{t('Equipo')}</Text>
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
          const rowStyle = [styles.tableRow, styles.fixedRow, own && styles.ownRow];
          return own ? <View key={row.slug} style={rowStyle}>{content}</View>
            : <Pressable key={row.slug} accessibilityRole="button" accessibilityLabel={t('Ver equipo: {{name}}', { name: row.name })}
                onPress={() => onRival(row)} style={rowStyle}>{content}</Pressable>;
        })}
      </View>
      <ScrollView horizontal style={{ flex: 1 }} showsHorizontalScrollIndicator accessibilityLabel={t('Estadísticas de la clasificación')}>
        <View><View style={[styles.tableHeader, styles.metricsRow]}>{columns.map(col => <Text key={col.key} style={styles.cell}>{t(col.label)}</Text>)}</View>
          {competition.table.map(row => <View key={row.slug} style={[styles.tableRow, styles.metricsRow, row.slug === teamSlug && styles.ownRow]}>{columns.map(col =>
            <Text key={col.key} style={styles.cell}>{col.key === 'difference' ? row.goalsFor - row.goalsAgainst : row[col.key]}</Text>)}</View>)}
        </View>
      </ScrollView>
    </View>
    <Text style={[styles.muted, { marginTop: 10 }]}>{t('PJ: partidos · V: victorias · E: empates · D: derrotas · GF/GC: goles a favor/en contra · DG: diferencia · Pts: puntos')}</Text>
  </View>;
}

const subscribeHydration = () => () => undefined;
type ScreenProps = { scope: string; clubName: string; preview?: boolean; teamSlug?: string | undefined; exampleMode?: boolean; historyClubId?: string; eaName?: string; eaId?: string; eaMetadata?: EaMetadata | undefined; sourceNotice?: string; discoveryNotice?: string | undefined; discovering?: boolean; onDiscover?: () => void; onChangeEa?: () => void };
export function CompetitionsScreen(props: ScreenProps) {
  const hydrated = useSyncExternalStore(subscribeHydration, () => true, () => false);
  // Local dates and times must be rendered on the device, not frozen into the static web export.
  if (!hydrated) return <Screen><ActivityIndicator color={colors.primary} /></Screen>;
  return <CompetitionsContent key={props.scope} {...props} />;
}
function CompetitionsContent({ scope, clubName, preview = false, teamSlug, exampleMode = false, historyClubId, eaName, eaId, eaMetadata, sourceNotice, discoveryNotice, discovering = false, onDiscover, onChangeEa }: ScreenProps) {
  useLanguage();
  const [state, setState] = useState<{ slug: string; data?: CompetitionData; error?: string; revision: number } | null>(null);
  const [reload, setReload] = useState(0);
  const [showEaDetails, setShowEaDetails] = useState(false);
  const [period, setPeriod] = useState<Period>('today');
  const [section, setSection] = useState<'day' | 'leagues'>('day');
  const [leagueKey, setLeagueKey] = useState<string | null>(null);
  const [leagueTab, setLeagueTab] = useState<'table' | 'matches'>('table');
  const [rival, setRival] = useState<{ name: string; slug: string; leagueKey: string | null; logoUrl?: string | null | undefined } | null>(null);
  const slug = teamSlug ?? null;
  useEffect(() => {
    if (!slug || exampleMode) return;
    const controller = new AbortController();
    const base = Platform.OS === 'web' ? '' : 'https://convosquad.com';
    const timer = setTimeout(() => controller.abort(), 25000);
    fetch(`${base}/.netlify/functions/vpg?team=${encodeURIComponent(slug)}`, { signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error(response.status === 404 ? 'not-found' : 'unavailable');
      const data = await response.json() as CompetitionData;
      if (!data.team || !Array.isArray(data.competitions) || !Array.isArray(data.matches)) throw new Error('unavailable');
      if (!controller.signal.aborted) setState({ slug, data, revision: reload });
    }).catch(error => {
      if (cancelled) return;
      setState(previous => ({ slug, ...(previous?.slug === slug && previous.data ? { data: previous.data } : {}), revision: reload, error: error.message === 'not-found' ? 'No se encontró ese equipo en VPG.' : 'No se pudo actualizar VPG. Inténtalo de nuevo.' }));
    }).finally(() => clearTimeout(timer));
    let cancelled = false;
    return () => { cancelled = true; clearTimeout(timer); controller.abort(); };
  }, [slug, exampleMode, reload]);
  // VPG refreshes here; EA history is collected independently on the server.
  useEffect(() => {
    if (!slug || exampleMode) return;
    const timer = setInterval(() => setReload(n => n + 1), 300000);
    return () => clearInterval(timer);
  }, [slug, exampleMode]);
  const live = state?.slug === slug ? state : null;
  const data = exampleMode ? sample : live?.data;
  const competition = data?.competitions.find(item => item.key === leagueKey);
  const rivalLeague = data?.competitions.find(item => item.key === rival?.leagueKey);
  const rivalRow = rivalLeague?.table.find(row => row.slug === rival?.slug);
  const loading = discovering || (!exampleMode && Boolean(slug) && (!live || live.revision !== reload));
  function refresh() { onDiscover?.(); setReload(n => n + 1); }
  function showRival(match: Fixture) {
    const ownHome = match.homeSlug === data?.team.slug;
    setRival({ name: ownHome ? match.away : match.home, slug: ownHome ? match.awaySlug : match.homeSlug,
      leagueKey: match.leagueSlug ? `${match.leagueSlug}:${match.season}` : null, logoUrl: ownHome ? match.awayLogoUrl : match.homeLogoUrl });
  }
  const now = new Date();
  const dayMatches = data ? fixturesForPeriod(data.matches, period, now) : [];
  const nextMatch = data?.matches.filter(item => item.status === 'scheduled' && Date.parse(item.date) >= now.getTime()).sort((a, b) => Date.parse(a.date) - Date.parse(b.date))[0];
  function goToCompetition(match: Fixture) {
    const key = match.leagueSlug ? `${match.leagueSlug}:${match.season}` : null;
    if (!key || !data?.competitions.some(item => item.key === key)) return;
    setLeagueKey(key); setLeagueTab('table'); setRival(null);
  }
  const back = () => { if (rival) setRival(null); else setLeagueKey(null); };
  return <Screen key={`${leagueKey ?? 'home'}:${rival?.slug ?? ''}`} footer={preview ? <View style={styles.previewNav}>{(['house', 'shirt', 'user-round-check', 'trophy'] as const).map((name, index) => <View key={name} style={styles.previewNavItem}><NavigationIcon name={name} color={index === 3 ? colors.primary : colors.muted} /><Text style={{ color: index === 3 ? colors.primary : colors.muted, fontSize: 10 }}>{t(['Inicio', 'Plantilla', 'Convocatoria', 'Competiciones'][index]!)}</Text></View>)}</View> : undefined} onRefresh={refresh} refreshing={loading}>
    <View style={styles.row}><View style={{ flex: 1 }}><Heading title={t(rival ? 'El rival' : competition ? competition.name : 'Competiciones')} subtitle={data?.team.name ?? clubName} /></View><NavigationIcon name="trophy" color={colors.primary} /></View>
    {preview ? <View style={styles.notice}><Text style={styles.eyebrow}>{t('VISTA PREVIA')}</Text><Text style={styles.muted}>{t(exampleMode ? 'Ejemplo con datos de VPG guardados el 28/11/2026. No es una conexión a tu club.' : 'Esta demostración no modifica la vinculación de ningún club.')}</Text></View> : null}
    {(competition || rival) ? <Pressable accessibilityRole="button" accessibilityLabel={t('Volver')} onPress={back} style={styles.inlineAction}><Text style={styles.link}>‹ {t('Volver')}</Text></Pressable> : null}
    {discoveryNotice ? <Card><Body>{t(discoveryNotice)}</Body>{!discovering ? <Button secondary label="Reintentar" onPress={refresh} /> : null}</Card> : null}
    {!exampleMode && live?.error ? <Card><Text accessibilityRole="alert" style={styles.error}>{t(live.error)}</Text>{data ? <Body>{t('Se muestran los últimos datos cargados; pueden estar desactualizados.')}</Body> : null}<Button label="Reintentar" onPress={() => setReload(n => n + 1)} /></Card> : null}
    {data && rival ? <>
      <Card><View style={styles.row}><TeamBadge name={rival.name} logoUrl={rival.logoUrl ?? rivalRow?.logoUrl} size={48} /><Text style={[styles.rivalName, { flex: 1 }]}>{rival.name}</Text></View><Body>{rivalLeague?.name ?? 'VPG'}</Body>
        {rivalRow ? <View style={styles.metrics}>{[[`${rivalRow.rank}.º`, 'Posición'], [rivalRow.points, 'Puntos'], [rivalRow.played, 'Partidos']].map(([value, label]) => <View key={label} style={styles.metric}><Text style={styles.metricValue}>{value}</Text><Text style={styles.muted}>{t(String(label))}</Text></View>)}</View> : <Body>{t('No hay clasificación disponible para este equipo.')}</Body>}
      </Card>
      <Button secondary label="Ver equipo en VPG" onPress={() => { void Linking.openURL(`https://virtualprogaming.com/team/${encodeURIComponent(rival.slug)}`); }} />
      <Card title={t('Partidos contra nuestro club')}><Body>{t('Solo se muestran los enfrentamientos incluidos en el calendario consultado.')}</Body></Card>
      {data.matches.filter(match => match.homeSlug === rival.slug || match.awaySlug === rival.slug).sort((a, b) => Date.parse(b.date) - Date.parse(a.date)).map(match => {
        const hasLeague = data.competitions.some(item => item.key === `${match.leagueSlug}:${match.season}`);
        return <FixtureCard key={match.id} match={match} actionLabel="Ver competición" {...(hasLeague ? { onAction: () => goToCompetition(match) } : {})} />;
      })}
    </> : data && competition ? <>
      <Body>{competition.community} · {t('Temporada {{n}}', { n: competition.season ?? '—' })}</Body>
      <Tabs items={[{ key: 'table', label: 'Clasificación' }, { key: 'matches', label: 'Partidos' }]} value={leagueTab} select={setLeagueTab} />
      {leagueTab === 'table' ? <Standings competition={competition} teamSlug={data.team.slug} ownLogo={data.team.logoUrl} onRival={row => setRival({ name: row.name, slug: row.slug, leagueKey: competition.key, logoUrl: row.logoUrl })} /> : fixturesForPeriod(data.matches.filter(match => `${match.leagueSlug}:${match.season}` === competition.key), 'all').map(match => <FixtureCard key={match.id} match={match} onAction={() => showRival(match)} />)}
      <Button label="Ver competición en VPG" secondary onPress={() => { void Linking.openURL(`https://virtualprogaming.com/league/${competition.slug}`); }} />
    </> : <>
      <Tabs items={[{ key: 'day', label: 'Jornada' }, { key: 'leagues', label: 'Ligas' }]} value={section} select={setSection} />
      {section === 'day' ? <>
        <Tabs items={periods} value={period} select={setPeriod} />
        <Text accessibilityRole="header" style={styles.sectionTitle}>{t(period === 'today' ? 'Jornada de hoy' : period === 'week' ? 'Esta semana' : 'Calendario')}</Text>
        {data && !dayMatches.length && !(period === 'today' && nextMatch) ? <Body>{t('No hay partidos en este período')}</Body> : null}
        {dayMatches.map(match => <FixtureCard key={match.id} match={match} onAction={() => showRival(match)} />)}
        {!dayMatches.length && nextMatch && period === 'today' ? <><Text accessibilityRole="header" style={styles.nextHeading}>{t('Próximo partido')}</Text><FixtureCard match={nextMatch} onAction={() => showRival(nextMatch)} /></> : null}
      </> : <>
        <Text style={styles.sectionTitle}>{t('Ligas de tu club')}</Text><Body>{t('Competiciones encontradas en los partidos publicados por VPG. Se vuelven a consultar al actualizar.')}</Body>
        {data && !data.competitions.length ? <Body>{t('No se encontraron ligas en el calendario consultado.')}</Body> : null}
        {data?.competitions.map(item => { const own = item.table.find(row => row.slug === data.team.slug); return <Pressable accessibilityRole="button" accessibilityLabel={`${t('Ver clasificación')}: ${item.name}`} key={item.key} onPress={() => { setLeagueKey(item.key); setLeagueTab('table'); }} style={styles.fixture}><Text style={styles.eyebrow}>{item.community}</Text><View style={styles.row}><View style={{ flex: 1 }}><Text style={styles.rivalName}>{item.name}</Text><Text style={styles.muted}>{t('Temporada {{n}}', { n: item.season ?? '—' })}</Text></View><Text style={styles.link}>→</Text></View>{own ? <Text style={styles.link}>{t('{{rank}}.º puesto · {{points}} puntos', { rank: own.rank, points: own.points })}</Text> : <Text style={styles.muted}>{t('Ver clasificación')}</Text>}</Pressable>; })}
      </>}
      <View style={styles.metaRow}>
        <Text style={[styles.muted, { flex: 1 }]}>{data ? t('Datos de VPG · {{date}}', { date: new Date(data.fetchedAt).toLocaleString(intlLocale()) }) : t('Consulta las ligas y partidos de tu equipo.')}</Text>
        {loading ? <ActivityIndicator color={colors.primary} /> : !exampleMode ? <Pressable accessibilityRole="button" onPress={refresh} style={styles.inlineAction}><Text style={styles.link}>{t('Actualizar')}</Text></Pressable> : null}
      </View>
      {eaName ? <View style={styles.linked}>
        <Pressable accessibilityRole="button" aria-expanded={showEaDetails} accessibilityState={{ expanded: showEaDetails }} onPress={() => setShowEaDetails(value => !value)} style={styles.inlineAction}>
          <View style={styles.row}><Text style={styles.link}>{t('Club de EA vinculado')}</Text>
            <Text style={[styles.muted, { flex: 1 }]} numberOfLines={1}>{eaName} {showEaDetails ? '⌃' : '⌄'}</Text>
            {eaId && !showEaDetails ? <Text style={styles.muted}>ID {eaId}</Text> : null}
          </View>
        </Pressable>
        {showEaDetails ? <>
          {eaId ? <EaIdentity name={eaName} id={eaId} metadata={eaMetadata} /> : null}
          {!preview ? <Body>{t('La vinculación está compartida con los miembros del club.')}</Body> : null}
          {sourceNotice ? <Body>{t(sourceNotice)}</Body> : null}
          {onChangeEa ? <Button secondary label="Cambiar club de EA" onPress={onChangeEa} /> : null}
        </> : null}
      </View> : null}
      {historyClubId ? <Button secondary label="Histórico del club" onPress={() => router.push('/club-history')} /> : null}
      {!preview ? <Button secondary label="Consultar convocatoria" onPress={() => router.push('/call-up')} /> : null}
    </>}
    {data && data.limited ? <Body>{t('VPG devuelve una ventana limitada de partidos. Esta vista puede no incluir todas las competiciones históricas.')}</Body> : null}
    {slug ? <Text style={styles.muted}>{t('Fuente de las competiciones: Virtual Pro Gaming.')}</Text> : null}

  </Screen>;
}
const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tabs: { flexDirection: 'row', padding: 4, borderWidth: 1, borderColor: colors.border, borderRadius: 14, gap: 3, backgroundColor: colors.surface },
  tab: { flex: 1, minHeight: 42, justifyContent: 'center', alignItems: 'center', borderRadius: 10, paddingHorizontal: 3 },
  selectedTab: { backgroundColor: colors.primary }, tabText: { color: colors.text, fontSize: 13, fontWeight: '700', textAlign: 'center' },
  notice: { padding: 9, gap: 2, borderRadius: 12, borderWidth: 1, borderColor: colors.border },
  eyebrow: { color: colors.primary, fontSize: 11, letterSpacing: 1, fontWeight: '700' },
  muted: { color: colors.muted, fontSize: 12, lineHeight: 19 }, link: { color: colors.primary, fontWeight: '700' },
  error: { color: colors.danger, fontSize: 14 }, smallButton: { padding: 10 },
  fixture: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 20, padding: 13, gap: 10 },
  pill: { color: colors.muted, fontSize: 11, padding: 5, borderRadius: 6, backgroundColor: colors.background },
  matchup: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6, paddingVertical: 8 },
  team: { flex: 1, alignItems: 'center', gap: 10 }, teamName: { fontSize: 12, fontWeight: '800', color: colors.text, textAlign: 'center' },
  score: { color: colors.text, fontSize: 24, fontWeight: '800' }, cardLink: { borderTopWidth: 1, borderColor: colors.border, paddingTop: 12, minHeight: 38 },
  sectionTitle: { color: colors.text, fontSize: 22, fontWeight: '800', marginTop: 8 }, rivalName: { color: colors.text, fontSize: 20, fontWeight: '800' },
  metrics: { flexDirection: 'row', gap: 8 }, metric: { flex: 1, alignItems: 'center', padding: 12, borderRadius: 12, backgroundColor: colors.background }, metricValue: { color: colors.text, fontSize: 24, fontWeight: '800' },
  table: { flexDirection: 'row', borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: colors.border },
  tableHeader: { backgroundColor: colors.surface, height: 44, justifyContent: 'center', paddingHorizontal: 8 },
  tableRow: { flexDirection: 'row', alignItems: 'center', height: 58, borderTopWidth: 1, borderColor: colors.border, paddingHorizontal: 8 },
  tableName: { flex: 1, minWidth: 0 }, teamLabel: { color: colors.text, fontSize: 12, fontWeight: '700' },
  fixedRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: 5, borderRightWidth: 1, borderColor: colors.border },
  metricsRow: { flexDirection: 'row', alignItems: 'center' },
  rank: { width: 17, color: colors.muted, fontSize: 11 }, points: { width: 29, textAlign: 'right', fontSize: 12 },
  ownLabel: { color: colors.primary, fontSize: 10, fontWeight: '700' },
  nextHeading: { color: colors.muted, fontSize: 15, fontWeight: '700' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: 1, borderColor: colors.border },
  linked: { gap: 6, borderTopWidth: 1, borderColor: colors.border, paddingBottom: 4 },
  inlineAction: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 2 }, cell: { width: 45, textAlign: 'center', color: colors.text, fontSize: 12 },
  ownRow: { backgroundColor: '#243C24' },
  previewNav: { flexDirection: 'row', paddingVertical: 16, borderTopWidth: 1, borderColor: colors.border, marginTop: 10 }, previewNavItem: { flex: 1, alignItems: 'center', gap: 5 },
});

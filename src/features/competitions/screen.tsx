import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Body, Button, Card, Field, Heading, Screen } from '@/components/ui';
import { NavigationIcon } from '@/components/navigation-icon';
import { colors } from '@/theme';
import { intlLocale, t, useLanguage } from '@/features/i18n/runtime';
import example from './example.json';
import { fixturesForPeriod, parseTeamLink } from './model';
import type { Competition, CompetitionData, Fixture, Period, Standing } from './model';

const sample = example as CompetitionData;
const periods: { key: Period; label: string }[] = [{ key: 'today', label: 'Hoy' }, { key: 'week', label: 'Esta semana' }, { key: 'all', label: 'Calendario' }];
function formatDate(value: string, time = false) {
  return new Intl.DateTimeFormat(intlLocale(), time ? { hour: '2-digit', minute: '2-digit' } : { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(value));
}
function Badge({ name, small = false }: { name: string; small?: boolean }) {
  return <View accessible={false} style={[styles.crest, small && { width: 34, height: 38, borderRadius: 10 }]}><Text style={[styles.crestText, small && { fontSize: 12 }]}>{name.split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()}</Text></View>;
}
function Tabs<T extends string>({ items, value, select }: { items: { key: T; label: string }[]; value: T; select: (key: T) => void }) {
  return <View style={styles.tabs}>{items.map(item => <Pressable key={item.key} accessibilityRole="tab" accessibilityState={{ selected: value === item.key }} onPress={() => select(item.key)} style={[styles.tab, value === item.key && styles.selectedTab]}><Text style={[styles.tabText, value === item.key && { color: colors.background }]}>{t(item.label)}</Text></Pressable>)}</View>;
}
function FixtureCard({ match, onRival }: { match: Fixture; onRival: () => void }) {
  return <View style={styles.fixture}>
    <View style={styles.row}><Text style={[styles.eyebrow, { flex: 1 }]}>{match.league ?? match.tournament ?? 'VPG'}</Text>{match.round != null ? <Text style={styles.pill}>{t('Jornada {{n}}', { n: match.round })}</Text> : null}</View>
    <Text style={styles.muted}>{formatDate(match.date)} · {t('Tu hora local')}</Text>
    <View style={styles.matchup}>
      <View style={styles.team}><Badge name={match.home} /><Text style={styles.teamName}>{match.home}</Text></View>
      <View style={{ alignItems: 'center' }}><Text style={styles.score}>{match.status === 'complete' ? `${match.homeScore ?? '–'} – ${match.awayScore ?? '–'}` : formatDate(match.date, true)}</Text><Text style={styles.muted}>{t(match.status === 'complete' ? 'Finalizado' : 'Programado')}</Text></View>
      <View style={styles.team}><Badge name={match.away} /><Text style={styles.teamName}>{match.away}</Text></View>
    </View>
    <Pressable accessibilityRole="button" onPress={onRival} style={styles.cardLink}><Text style={styles.link}>{t('Ver rival')} →</Text></Pressable>
  </View>;
}
function Standings({ competition, teamSlug, rivalSlug, onRival }: { competition: Competition; teamSlug: string; rivalSlug?: string | undefined; onRival: (row: Standing) => void }) {
  if (competition.tableError) return <Body>{t('La clasificación no está disponible. Prueba a actualizar.')}</Body>;
  if (!competition.table.length) return <Body>{t('VPG aún no ha publicado la clasificación.')}</Body>;
  const columns: { key: keyof Standing | 'difference'; label: string }[] = [
    { key: 'points', label: 'Pts' }, { key: 'played', label: 'PJ' }, { key: 'wins', label: 'V' }, { key: 'draws', label: 'E' }, { key: 'losses', label: 'D' },
    { key: 'goalsFor', label: 'GF' }, { key: 'goalsAgainst', label: 'GC' }, { key: 'difference', label: 'DG' },
  ];
  return <View>
    <Text style={[styles.muted, { marginBottom: 10 }]}>{t('Desliza las estadísticas para ver todas las columnas.')}</Text>
    <View style={styles.table}>
      <View style={{ width: 156 }}>
        <View style={styles.tableHeader}><Text style={styles.muted}>#   {t('Equipo')}</Text></View>
        {competition.table.map(row => <Pressable key={row.slug} accessibilityRole="button" accessibilityLabel={t('Ver equipo: {{name}}', { name: row.name })} disabled={row.slug === teamSlug} onPress={() => onRival(row)} style={[styles.tableRow, row.slug === teamSlug && styles.ownRow, row.slug === rivalSlug && styles.rivalRow]}><Text style={[styles.muted, { width: 23 }]}>{row.rank}</Text><Text numberOfLines={2} style={[styles.tableName, row.slug === teamSlug && styles.link]}>{row.name}</Text></Pressable>)}
      </View>
      <ScrollView horizontal style={{ flex: 1 }} showsHorizontalScrollIndicator>
        <View><View style={[styles.tableHeader, styles.row]}>{columns.map(col => <Text key={col.key} style={styles.cell}>{t(col.label)}</Text>)}</View>
          {competition.table.map(row => <View key={row.slug} style={[styles.tableRow, row.slug === teamSlug && styles.ownRow, row.slug === rivalSlug && styles.rivalRow]}>{columns.map(col => <Text key={col.key} style={[styles.cell, col.key === 'points' && styles.link]}>{col.key === 'difference' ? row.goalsFor - row.goalsAgainst : row[col.key]}</Text>)}</View>)}
        </View>
      </ScrollView>
    </View>
    <Text style={[styles.muted, { marginTop: 10 }]}>{t('PJ: partidos · V: victorias · E: empates · D: derrotas · GF/GC: goles a favor/en contra · DG: diferencia · Pts: puntos')}</Text>
  </View>;
}

const subscribeHydration = () => () => undefined;
type ScreenProps = { scope: string; clubName: string; preview?: boolean };
export function CompetitionsScreen(props: ScreenProps) {
  const hydrated = useSyncExternalStore(subscribeHydration, () => true, () => false);
  // Local dates and times must be rendered on the device, not frozen into the static web export.
  if (!hydrated) return <Screen><ActivityIndicator color={colors.primary} /></Screen>;
  return <CompetitionsContent key={props.scope} {...props} />;
}
function CompetitionsContent({ scope, clubName, preview = false }: ScreenProps) {
  useLanguage();
  const [saved, setSaved] = useState<{ scope: string; slug: string | null } | null>(null);
  const [exampleMode, setExampleMode] = useState(preview);
  const [input, setInput] = useState('');
  const [inputError, setInputError] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const [state, setState] = useState<{ slug: string; data?: CompetitionData; error?: string; revision: number } | null>(null);
  const [reload, setReload] = useState(0);
  const [period, setPeriod] = useState<Period>('today');
  const [section, setSection] = useState<'day' | 'leagues'>('day');
  const [leagueKey, setLeagueKey] = useState<string | null>(null);
  const [leagueTab, setLeagueTab] = useState<'table' | 'matches'>('table');
  const [rival, setRival] = useState<{ name: string; slug: string; leagueKey: string | null } | null>(null);
  const slug = saved?.scope === scope ? saved.slug : null;
  useEffect(() => {
    let mounted = true;
    AsyncStorage.getItem(`convosquad:vpg-preview:${scope}`).then(value => { if (mounted) { const valid = value && /^[a-zA-Z0-9_-]{1,100}$/.test(value) ? value : null; setSaved({ scope, slug: valid }); if (valid) setExampleMode(false); } }).catch(() => { if (mounted) setSaved({ scope, slug: null }); });
    return () => { mounted = false; };
  }, [scope, preview]);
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
  // Refresh only while this screen is mounted; this first version does not collect a server history.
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
  const loading = !exampleMode && Boolean(slug) && (!live || live.revision !== reload);
  function showRival(match: Fixture) {
    const ownHome = match.homeSlug === data?.team.slug;
    setRival({ name: ownHome ? match.away : match.home, slug: ownHome ? match.awaySlug : match.homeSlug,
      leagueKey: match.leagueSlug ? `${match.leagueSlug}:${match.season}` : null });
  }
  async function selectTeam() {
    const next = parseTeamLink(input);
    if (!next) { setInputError('Pega el enlace del equipo, por ejemplo https://virtualprogaming.com/team/wabisabi-eclub'); return; }
    try { await AsyncStorage.setItem(`convosquad:vpg-preview:${scope}`, next); }
    catch { setInputError('No se pudo guardar la selección en este dispositivo.'); return; }
    setSaved({ scope, slug: next }); setExampleMode(false); setShowSettings(false); setInputError(''); setLeagueKey(null); setRival(null); setReload(n => n + 1);
  }
  const now = new Date();
  const dayMatches = data ? fixturesForPeriod(data.matches, period, now) : [];
  const nextMatch = data?.matches.filter(item => item.status === 'scheduled' && Date.parse(item.date) >= now.getTime()).sort((a, b) => Date.parse(a.date) - Date.parse(b.date))[0];
  const back = () => { if (rival) setRival(null); else setLeagueKey(null); };
  return <Screen key={`${leagueKey ?? 'home'}:${rival?.slug ?? ''}`} footer={preview ? <View style={styles.previewNav}>{(['house', 'shirt', 'user-round-check', 'trophy'] as const).map((name, index) => <View key={name} style={styles.previewNavItem}><NavigationIcon name={name} color={index === 3 ? colors.primary : colors.muted} /><Text style={{ color: index === 3 ? colors.primary : colors.muted, fontSize: 10 }}>{t(['Inicio', 'Plantilla', 'Convocatoria', 'Competiciones'][index]!)}</Text></View>)}</View> : undefined} onRefresh={() => setReload(n => n + 1)} refreshing={loading}>
    <View style={styles.row}><View style={{ flex: 1 }}><Heading title={t(rival ? 'El rival' : competition ? competition.name : 'Competiciones')} subtitle={data?.team.name ?? clubName} /></View><NavigationIcon name="trophy" color={colors.primary} /></View>
    <View style={styles.notice}><Text style={styles.eyebrow}>{t('VISTA PREVIA')}</Text><Text style={styles.muted}>{t(exampleMode ? 'Ejemplo con datos de VPG guardados el 28/11/2026. No es una conexión a tu club.' : 'Primera versión web. La selección se guarda solo para ti en este dispositivo.')}</Text></View>
    {(competition || rival) ? <Button label="Volver" secondary onPress={back} /> : null}
    {!competition && !rival ? <>
      <View style={styles.row}><View style={{ flex: 1 }}><Text style={styles.muted}>{data ? t('Datos de VPG · {{date}}', { date: new Date(data.fetchedAt).toLocaleString(intlLocale()) }) : t('Consulta las ligas y partidos de tu equipo.')}</Text></View>{loading ? <ActivityIndicator color={colors.primary} /> : <Pressable accessibilityRole="button" onPress={() => { if (exampleMode) { setInput('https://virtualprogaming.com/team/wabisabi-eclub'); setShowSettings(true); } else setReload(n => n + 1); }} style={styles.smallButton}><Text style={styles.link}>{t('Actualizar')}</Text></Pressable>}</View>
      <Button secondary label={showSettings ? 'Cerrar selección' : 'Seleccionar equipo de VPG'} onPress={() => setShowSettings(value => !value)} />
      {showSettings || (!data && !slug) ? <Card title={t('Equipo de Virtual Pro Gaming')}><Body>{t('Pega el enlace de tu equipo en VPG. Sus competiciones se descubren desde el calendario.')}</Body><Field label={t('Enlace del equipo en VPG')} value={input} onChangeText={setInput} autoCapitalize="none" placeholder="https://virtualprogaming.com/team/…" />{inputError ? <Text accessibilityRole="alert" style={styles.error}>{t(inputError)}</Text> : null}<Button label="Consultar equipo" onPress={() => { void selectTeam(); }} /><Button secondary label="Explorar ejemplo de WABI SABI" onPress={() => { setExampleMode(true); setShowSettings(false); }} /></Card> : null}
    </> : null}
    {!exampleMode && live?.error ? <Card><Text accessibilityRole="alert" style={styles.error}>{t(live.error)}</Text>{data ? <Body>{t('Se muestran los últimos datos cargados; pueden estar desactualizados.')}</Body> : null}<Button label="Reintentar" onPress={() => setReload(n => n + 1)} /></Card> : null}
    {data && data.limited ? <Body>{t('VPG devuelve una ventana limitada de partidos. Esta vista puede no incluir todas las competiciones históricas.')}</Body> : null}
    {data && rival ? <>
      <Card><View style={styles.row}><Badge name={rival.name} /><Text style={[styles.rivalName, { flex: 1 }]}>{rival.name}</Text></View><Body>{rivalLeague?.name ?? 'VPG'}</Body>
        {rivalRow ? <View style={styles.metrics}>{[[`${rivalRow.rank}.º`, 'Posición'], [rivalRow.points, 'Puntos'], [rivalRow.played, 'Partidos']].map(([value, label]) => <View key={label} style={styles.metric}><Text style={styles.metricValue}>{value}</Text><Text style={styles.muted}>{t(String(label))}</Text></View>)}</View> : <Body>{t('No hay clasificación disponible para este equipo.')}</Body>}
      </Card>
      <Button secondary label="Ver equipo en VPG" onPress={() => { void Linking.openURL(`https://virtualprogaming.com/team/${encodeURIComponent(rival.slug)}`); }} />
      <Card title={t('Partidos contra nuestro club')}><Body>{t('Solo se muestran los enfrentamientos incluidos en el calendario consultado.')}</Body></Card>
      {data.matches.filter(match => match.homeSlug === rival.slug || match.awaySlug === rival.slug).sort((a, b) => Date.parse(b.date) - Date.parse(a.date)).map(match => <FixtureCard key={match.id} match={match} onRival={() => { setRival(null); setLeagueKey(match.leagueSlug ? `${match.leagueSlug}:${match.season}` : null); }} />)}
    </> : data && competition ? <>
      <Body>{competition.community} · {t('Temporada {{n}}', { n: competition.season ?? '—' })}</Body>
      <Tabs items={[{ key: 'table', label: 'Clasificación' }, { key: 'matches', label: 'Partidos' }]} value={leagueTab} select={setLeagueTab} />
      {leagueTab === 'table' ? <Standings competition={competition} teamSlug={data.team.slug} onRival={row => setRival({ name: row.name, slug: row.slug, leagueKey: competition.key })} /> : fixturesForPeriod(data.matches.filter(match => `${match.leagueSlug}:${match.season}` === competition.key), 'all').map(match => <FixtureCard key={match.id} match={match} onRival={() => showRival(match)} />)}
      <Button label="Ver competición en VPG" secondary onPress={() => { void Linking.openURL(`https://virtualprogaming.com/league/${competition.slug}`); }} />
    </> : data ? <>
      <Tabs items={[{ key: 'day', label: 'Jornada' }, { key: 'leagues', label: 'Ligas' }]} value={section} select={setSection} />
      {section === 'day' ? <>
        <Text accessibilityRole="header" style={styles.sectionTitle}>{t(period === 'today' ? 'Jornada de hoy' : period === 'week' ? 'Esta semana' : 'Calendario')}</Text>
        <Tabs items={periods} value={period} select={setPeriod} />
        {!dayMatches.length ? <Card title={t('No hay partidos en este período')}><Body>{t('Puedes consultar el calendario completo o el próximo encuentro.')}</Body></Card> : null}
        {dayMatches.map(match => <FixtureCard key={match.id} match={match} onRival={() => showRival(match)} />)}
        {!dayMatches.length && nextMatch && period !== 'all' ? <><Text style={styles.sectionTitle}>{t('Próximo partido')}</Text><FixtureCard match={nextMatch} onRival={() => showRival(nextMatch)} /></> : null}
      </> : <>
        <Text style={styles.sectionTitle}>{t('Ligas de tu club')}</Text><Body>{t('Competiciones encontradas en los partidos publicados por VPG. Se vuelven a consultar al actualizar.')}</Body>
        {!data.competitions.length ? <Body>{t('No se encontraron ligas en el calendario consultado.')}</Body> : null}
        {data.competitions.map(item => { const own = item.table.find(row => row.slug === data.team.slug); return <Pressable accessibilityRole="button" accessibilityLabel={`${t('Ver clasificación')}: ${item.name}`} key={item.key} onPress={() => { setLeagueKey(item.key); setLeagueTab('table'); }} style={styles.fixture}><Text style={styles.eyebrow}>{item.community}</Text><View style={styles.row}><View style={{ flex: 1 }}><Text style={styles.rivalName}>{item.name}</Text><Text style={styles.muted}>{t('Temporada {{n}}', { n: item.season ?? '—' })}</Text></View><Text style={styles.link}>→</Text></View>{own ? <Text style={styles.link}>{t('{{rank}}.º puesto · {{points}} puntos', { rank: own.rank, points: own.points })}</Text> : <Text style={styles.muted}>{t('Ver clasificación')}</Text>}</Pressable>; })}
      </>}
      {!preview ? <Button secondary label="Consultar convocatoria" onPress={() => router.push('/call-up')} /> : null}
    </> : null}
    <Text style={styles.muted}>{t('Fuente: Virtual Pro Gaming. Sin histórico propio ni sincronización en segundo plano en esta primera versión.')}</Text>

  </Screen>;
}
const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tabs: { flexDirection: 'row', padding: 4, borderWidth: 1, borderColor: colors.border, borderRadius: 14, gap: 3, backgroundColor: colors.surface },
  tab: { flex: 1, minHeight: 42, justifyContent: 'center', alignItems: 'center', borderRadius: 10, paddingHorizontal: 3 },
  selectedTab: { backgroundColor: colors.primary }, tabText: { color: colors.text, fontSize: 13, fontWeight: '700', textAlign: 'center' },
  notice: { padding: 14, gap: 6, borderRadius: 12, borderWidth: 1, borderColor: colors.border },
  eyebrow: { color: colors.primary, fontSize: 11, letterSpacing: 1, fontWeight: '700' },
  muted: { color: colors.muted, fontSize: 12, lineHeight: 19 }, link: { color: colors.primary, fontWeight: '700' },
  error: { color: colors.danger, fontSize: 14 }, smallButton: { padding: 10 },
  fixture: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 20, padding: 16, gap: 14 },
  pill: { color: colors.muted, fontSize: 11, padding: 5, borderRadius: 6, backgroundColor: colors.background },
  matchup: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6, paddingVertical: 8 },
  team: { flex: 1, alignItems: 'center', gap: 10 }, teamName: { fontSize: 12, fontWeight: '800', color: colors.text, textAlign: 'center' },
  score: { color: colors.text, fontSize: 26, fontWeight: '800' }, crest: { width: 52, height: 60, borderRadius: 17, borderWidth: 2, borderColor: colors.primary, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  crestText: { color: colors.primary, fontSize: 19, fontWeight: '800' }, cardLink: { borderTopWidth: 1, borderColor: colors.border, paddingTop: 12, minHeight: 38 },
  sectionTitle: { color: colors.text, fontSize: 22, fontWeight: '800', marginTop: 8 }, rivalName: { color: colors.text, fontSize: 20, fontWeight: '800' },
  metrics: { flexDirection: 'row', gap: 8 }, metric: { flex: 1, alignItems: 'center', padding: 12, borderRadius: 12, backgroundColor: colors.background }, metricValue: { color: colors.text, fontSize: 24, fontWeight: '800' },
  table: { flexDirection: 'row', borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: colors.border },
  tableHeader: { backgroundColor: colors.surface, height: 44, justifyContent: 'center', paddingHorizontal: 8 },
  tableRow: { flexDirection: 'row', alignItems: 'center', height: 58, borderTopWidth: 1, borderColor: colors.border, paddingHorizontal: 8 },
  tableName: { flex: 1, color: colors.text, fontSize: 12, fontWeight: '600' }, cell: { width: 45, textAlign: 'center', color: colors.text, fontSize: 12 },
  ownRow: { backgroundColor: '#243C24' }, rivalRow: { backgroundColor: '#263439' },
  previewNav: { flexDirection: 'row', paddingVertical: 16, borderTopWidth: 1, borderColor: colors.border, marginTop: 10 }, previewNavItem: { flex: 1, alignItems: 'center', gap: 5 },
});

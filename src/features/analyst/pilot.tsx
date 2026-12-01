import { useCallback, useEffect, useRef, useState } from 'react';
import { router } from 'expo-router';
import { Text } from 'react-native';
import { Body, Button, Card, Field, styles } from '@/components/ui';
import { intlLocale, t } from '@/features/i18n/runtime';
import { requireSupabase } from '@/lib/supabase';

type Mode = 'all' | 'friendlyMatch' | 'leagueMatch' | 'playoffMatch';
type Metric = 'goals' | 'assists' | 'passes_completed' | 'tackles_successful';
type Task = 'recent' | 'compare' | 'leaders' | 'unsupported';
type Plan = { task: Task; mode: Mode; metric: Metric };
type Match = { at: string; mode: Mode; rival: string; gf: number | null; ga: number | null };
type Form = { count: number; scored: number; wins: number; draws: number; losses: number; gf: number; ga: number; matches: Match[] };
type Scope = { mode: Mode; partial: boolean; lastSync: string | null };
type Evidence = { kind: 'unsupported' } |
  (Scope & ({ kind: 'recent'; current: Form } |
  { kind: 'compare'; available: number; current: Form | null; previous: Form | null } |
  { kind: 'leaders'; metric: Metric; archiveMatches: number; rows: { name: string; value: number }[] }));
type Reply = { code: 'answer'; plan: Plan; evidence: Evidence } | { code: 'ready' | 'disabled' | 'quota' | 'no_archive' | 'unavailable' | 'forbidden' };
type Turn = { id: number; question: string; reply: Reply };

const modes: Record<Mode, string> = { all: 'Todos los partidos', friendlyMatch: 'Amistosos', leagueMatch: 'Liga de EA', playoffMatch: 'Playoffs de EA' };
const metrics: Record<Metric, string> = { goals: 'Goles', assists: 'Asistencias', passes_completed: 'Pases completados', tackles_successful: 'Entradas con éxito' };
const examples = ['¿Cómo nos fue en los últimos cinco partidos?', '¿Quién completó más pases?', '¿Marcamos más que en los cinco partidos anteriores?'] as const;

async function analyst(body: object): Promise<Reply> {
  const { data, error } = await requireSupabase().functions.invoke<Reply>('club-analyst', { body });
  return error || !data ? { code: 'unavailable' } : data;
}

function Results({ form, timezone }: { form: Form; timezone: string }) {
  const date = new Intl.DateTimeFormat(intlLocale(), { dateStyle: 'medium', timeZone: timezone });
  return <>
    {form.scored > 0 ? <Body>{t('{{n}} partidos · {{wins}} V · {{draws}} E · {{losses}} D · {{gf}}–{{ga}} en goles', {
      n: form.scored, wins: form.wins, draws: form.draws, losses: form.losses, gf: form.gf, ga: form.ga,
    })}</Body> : null}
    {form.count > form.scored ? <Body>{t('Partidos sin marcador verificable: {{n}}', { n: form.count - form.scored })}</Body> : null}
    {form.matches.map((match, index) => <Body key={index}>
      {date.format(new Date(match.at))} · {match.rival || t('Rival')} · {match.gf ?? '—'}–{match.ga ?? '—'}
    </Body>)}
  </>;
}

function Answer({ reply, timezone }: { reply: Reply; timezone: string }) {
  if (reply.code !== 'answer') return <Body>{t(reply.code === 'quota' ? 'Se ha alcanzado el límite de consultas de Analista.'
    : reply.code === 'no_archive' ? 'Todavía no hay partidos de EA guardados para este club.' : 'Analista no está disponible ahora. Inténtalo más tarde.')}</Body>;
  const e = reply.evidence;
  if (e.kind === 'unsupported') return <Body>{t('Por ahora puedo resumir los últimos partidos, comparar resultados del mismo modo, o mostrar líderes de goles, asistencias, pases y entradas.')}</Body>;
  return <>
    <Body>EA · {t(modes[e.mode])}</Body>
    {e.kind === 'recent' ? e.current.count > 0 ? <Results form={e.current} timezone={timezone} /> : <Body>{t('Todavía no hay partidos de EA guardados para este club.')}</Body> : null}
    {e.kind === 'compare' ? e.current && e.previous ? <>
      <Text accessibilityRole="header" style={styles.cardTitle}>{t('Últimos cinco partidos')}</Text>
      <Results form={e.current} timezone={timezone} />
      <Text accessibilityRole="header" style={styles.cardTitle}>{t('Cinco partidos anteriores')}</Text>
      <Results form={e.previous} timezone={timezone} />
      <Body>{t(e.current.gf > e.previous.gf ? 'El equipo marcó más goles en los últimos cinco partidos.' : e.current.gf < e.previous.gf
        ? 'El equipo marcó menos goles en los últimos cinco partidos.' : 'El equipo marcó los mismos goles en ambos tramos.')}</Body>
    </> : <Body>{t('Para comparar hacen falta diez partidos con marcador del mismo modo. Hay {{n}} disponibles.', { n: e.available })}</Body> : null}
    {e.kind === 'leaders' ? <>
      <Body>{t(metrics[e.metric])} · {t('Partidos guardados: {{n}}', { n: e.archiveMatches })}</Body>
      {e.rows.length ? e.rows.map((row, i) => <Body key={i}>{row.name} · {new Intl.NumberFormat(intlLocale()).format(row.value)}</Body>)
        : <Body>{t('No hay jugadores con registros en esta clasificación para los partidos seleccionados.')}</Body>}
    </> : null}
    {e.partial ? <Body>{t('Cobertura parcial')}</Body> : null}
    <Button secondary label={t('Ver estadísticas')} onPress={() => router.navigate({ pathname: '/club-history', params: {
      view: 'stats', tab: e.kind === 'leaders' ? 'players' : 'matches', mode: e.mode, back: '/analyst',
      ...(e.kind === 'leaders' ? { ranking: e.metric } : {}),
    } })} />
  </>;
}

export function AnalystPilot({ clubId, timezone }: { clubId: string; timezone: string }) {
  const [available, setAvailable] = useState<boolean | null>(null);
  const [question, setQuestion] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const serial = useRef(0);
  const previous = useRef<Plan | null>(null);
  useEffect(() => {
    let current = true;
    void analyst({ action: 'status', clubId }).then(reply => {
      if (current) setAvailable(reply.code === 'ready');
    }).catch(() => { if (current) setAvailable(false); });
    return () => { current = false; };
  }, [clubId]);
  const ask = useCallback(async (value: string) => {
    const clean = value.trim();
    if (!available || !clean || clean.length > 400 || lock.current) return;
    lock.current = true;
    setBusy(true);
    setQuestion('');
    try {
      const reply = await analyst({ action: 'ask', clubId, question: clean, previous: previous.current })
        .catch((): Reply => ({ code: 'unavailable' }));
      if (reply.code === 'answer' && reply.plan.task !== 'unsupported') previous.current = reply.plan;
      const id = ++serial.current;
      setTurns(items => [...items.slice(-7), { id, question: clean, reply }]);
    } finally { lock.current = false; setBusy(false); }
  }, [available, clubId]);
  if (available === null) return <Body>{t('Cargando…')}</Body>;
  if (!available) return <Card title={t('En desarrollo')}>
    <Body>{t('Aquí podrás hacer preguntas sobre los partidos, las estadísticas y la evolución de tu equipo. El chat aún no está disponible.')}</Body>
  </Card>;
  return <>
    {turns.length === 0 ? <Card title={t('Pregunta sobre tu equipo')}>
      {examples.map(example => <Button key={example} secondary label={example} disabled={busy} onPress={() => void ask(t(example))} />)}
    </Card> : null}
    {turns.map(turn => <Card key={turn.id} title={turn.question}><Answer reply={turn.reply} timezone={timezone} /></Card>)}
    <Card>
      <Field label={t('Tu pregunta')} value={question} onChangeText={setQuestion} maxLength={400} multiline editable={!busy} />
      <Body>{t('Tu pregunta se envía al proveedor de IA. No incluyas datos personales.')}</Body>
      <Button label={t(busy ? 'Un momento…' : 'Preguntar')} disabled={busy || !question.trim()} onPress={() => void ask(question)} />
    </Card>
  </>;
}

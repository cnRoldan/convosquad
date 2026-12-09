import { useState } from 'react';
import { Linking, Platform, Share } from 'react-native';
import { Body, Button, Card, Field, Message } from '@/components/ui';
import { intlLocale, t, useLanguage } from '@/features/i18n/runtime';
import { chroniclePassingComparison } from './chronicle-passing';

const shareLimit = 3000;
const coverageNotice = 'Solo se incluyen partidos confirmados. Los marcadores registrados por EA pueden incluir resultados administrativos.';

const modes = { leagueMatch: 'Liga de EA', friendlyMatch: 'Amistoso de EA', playoffMatch: 'Playoff de EA' } as const;
export type ChronicleGroup = {
  mode: keyof typeof modes; eaClubId: string; platform: string; matchCount: number;
  scored: number; wins: number; draws: number; losses: number; goalsFor: number | null; goalsAgainst: number | null;
  previousCallUps: number; previousScored: number; previousGoalsFor: number | null; previousGoalsAgainst: number | null;
  playerEntries: number; passEntries: number; matchesWithPasses: number; completedPasses: number | null;
  passPairCoverage?: { entries: number; matches: number; attempts: number | null; recordedAsMade: number | null };
  previousPassPairCoverage?: { callUps: number; matches: number; attempts: number | null; recordedAsMade: number | null };
  highlights: { name: string; goals: number | null; assists: number | null }[];
};

function groupLines(g: ChronicleGroup, multipleClubs: boolean, number: Intl.NumberFormat) {
  const lines = [
    `${t(modes[g.mode])}${multipleClubs ? ` · EA ${g.eaClubId} · ${g.platform}` : ''}`,
    t('Marcadores EA: {{scored}} de {{total}} partidos.', { scored: g.scored, total: g.matchCount }),
  ];
  if (g.scored && g.goalsFor !== null && g.goalsAgainst !== null) {
    lines.push(t('{{wins}} V · {{draws}} E · {{losses}} D | Goles: {{for}} a favor, {{against}} en contra.', {
      wins: g.wins, draws: g.draws, losses: g.losses, for: g.goalsFor, against: g.goalsAgainst,
    }));
    if (g.previousCallUps >= 3 && g.previousScored && g.previousGoalsFor !== null && g.previousGoalsAgainst !== null) {
      const average = (total: number, games: number) => number.format(total / games);
      const signedGap = (current: number, previous: number) => {
        const delta = (current * g.previousScored - previous * g.scored) / (g.scored * g.previousScored);
        const amount = Math.round(Math.abs(delta) * 100) / 100;
        return amount ? `${delta < 0 ? '−' : '+'}${number.format(amount)}` : number.format(0);
      };
      lines.push(t('Goles por partido (a favor/en contra): {{gf}}/{{ga}} frente a {{previousGf}}/{{previousGa}} en {{sessions}} convocatorias anteriores ({{matches}} partidos con marcador).', {
        gf: average(g.goalsFor, g.scored), ga: average(g.goalsAgainst, g.scored),
        previousGf: average(g.previousGoalsFor, g.previousScored), previousGa: average(g.previousGoalsAgainst, g.previousScored),
        sessions: g.previousCallUps, matches: g.previousScored,
      }));
      lines.push(t('Cambio por partido: {{gf}} goles a favor y {{ga}} en contra.', {
        gf: signedGap(g.goalsFor, g.previousGoalsFor), ga: signedGap(g.goalsAgainst, g.previousGoalsAgainst),
      }));
    } else lines.push(t('Aún no hay tres convocatorias comparables con marcador.'));
  }
  const paired = g.passPairCoverage;
  if (paired && paired.entries > 0 && paired.attempts !== null && paired.recordedAsMade !== null) {
    lines.push(t('Pases registrados por EA: {{made}} de {{attempts}} intentos ({{entries}} de {{players}} registros de participación, en {{games}} partidos).', {
      made: number.format(paired.recordedAsMade), attempts: number.format(paired.attempts),
      entries: paired.entries, players: g.playerEntries, games: paired.matches,
    }));
  } else if (g.completedPasses !== null) lines.push(t('Pases completados anotados por EA: {{count}} ({{entries}} de {{players}} registros de participación, en {{games}} partidos).', {
    count: number.format(g.completedPasses), entries: g.passEntries, players: g.playerEntries, games: g.matchesWithPasses,
  }));
  const comparison = chroniclePassingComparison(paired, g.previousPassPairCoverage);
  if (comparison) {
    const percent = new Intl.NumberFormat(intlLocale(), { style: 'percent', maximumFractionDigits: 1 });
    lines.push(t('Precisión en los pases registrados por EA: {{current}} frente a {{previous}} en {{sessions}} convocatorias anteriores ({{matches}} partidos con datos de pases).', {
      current: percent.format(comparison.currentRate), previous: percent.format(comparison.previousRate),
      sessions: comparison.sessions, matches: comparison.matches,
    }));
  }
  if (g.highlights.length) lines.push(t('Aportaciones registradas: {{players}}.', {
    players: g.highlights.map(p => `${p.name} (${[
      p.goals !== null ? t('goles: {{n}}', { n: p.goals }) : null,
      p.assists !== null ? t('asistencias: {{n}}', { n: p.assists }) : null,
    ].filter(Boolean).join(', ')})`).join(' · '),
  }));
  return lines.join('\n');
}

export type AiChronicleDraft = { evidenceKey?: string; headline: string; observations: { text: string; evidenceIds: string[] }[] };

export function EaChronicle({ groups, date, hidden }: {
  groups: ChronicleGroup[]; date: string; hidden?: boolean;
}) {
  useLanguage();
  const multipleClubs = new Set(groups.map(g => `${g.eaClubId}:${g.platform}`)).size > 1;
  const formatter = new Intl.NumberFormat(intlLocale(), { maximumFractionDigits: 2 });
  const title = t('Resumen postconvocatoria');
  const preview = [`${title} · ${date}`, ...groups.map(group => groupLines(group, multipleClubs, formatter)), t(coverageNotice)].join('\n\n');
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [handoff, setHandoff] = useState<'idle' | 'opening' | 'copied' | 'failed'>('idle');
  const web = Platform.OS === 'web';
  const shareable = draft?.trim() ?? '';
  const tooLong = shareable.length > shareLimit;
  const share = async () => {
    if (!shareable || tooLong) return;
    setError(false);
    try { await Linking.openURL(`https://wa.me/?text=${encodeURIComponent(shareable)}`); }
    catch { setError(true); }
  };

  async function shareFullDraft() {
    if (!draft?.trim() || handoff === 'opening') return;
    setHandoff('opening');
    try {
      if (web) {
        await navigator.clipboard.writeText(draft);
        setHandoff('copied');
      } else {
        await Share.share({ message: draft });
        setHandoff('idle');
      }
    } catch { setHandoff('failed'); }
  }

  if (hidden || (!groups.length && draft === null)) return null;
  return <Card title={title}>
    <Body>{t(coverageNotice)}</Body>
    {draft !== null ? <>
      <Field label={title} value={draft} onChangeText={value => { setDraft(value); setError(false); setHandoff('idle'); }} editable={handoff !== 'opening'} multiline style={{ minHeight: 160, textAlignVertical: 'top' }} />
      {tooLong ? <Message>{t('El resumen completo supera los {{limit}} caracteres. Acórtalo para abrirlo en WhatsApp o copia el texto entero.', { limit: formatter.format(shareLimit) })}</Message> : null}
      <Button label={t('Abrir en WhatsApp')} disabled={!shareable || tooLong || handoff === 'opening'} onPress={() => { void share(); }} />
      {error ? <Message error>{t('No se pudo abrir WhatsApp. Puedes copiar el texto del resumen.')}</Message> : null}
      <Button secondary label={t(web ? 'Copiar resumen' : 'Compartir texto completo')} disabled={!shareable || handoff === 'opening'} onPress={() => { void shareFullDraft(); }} />
      {handoff === 'copied' ? <Message>{t('Resumen copiado.')}</Message> : null}
      {handoff === 'failed' ? <Message error>{t('Puedes seleccionar y copiar el texto desde el editor.')}</Message> : null}
      <Button secondary label={t('Cancelar')} disabled={handoff === 'opening'} onPress={() => { setError(false); setHandoff('idle'); setDraft(null); }} />
    </> : <>
      {groups.map(group => <Body key={`${group.eaClubId}:${group.platform}:${group.mode}`}>{groupLines(group, multipleClubs, formatter)}</Body>)}
      <Button secondary label={t('Compartir resumen postconvocatoria')} onPress={() => { setDraft(preview); }} />
    </>}
  </Card>;
}

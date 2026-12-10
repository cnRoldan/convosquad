import { useCallback, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { Body, Button, Card, Message } from '@/components/ui';
import { t, useLanguage } from '@/features/i18n/runtime';
import { useResource } from '@/hooks/use-resource';
import { requireSupabase } from '@/lib/supabase';
import { unwrap } from '@/lib/backend-result';
import { colors } from '@/theme';
import { AiChroniclePublication } from './ai-chronicle-publication';
import { EaChronicle, type ChronicleGroup, type AiChronicleDraft } from './ea-chronicle';

type Match = {
  id: string; played_at: string; match_type: 'leagueMatch' | 'friendlyMatch' | 'playoffMatch';
  suggested: boolean; selected: boolean; opponent: string | null; goals_for: number | null; goals_against: number | null;
};
type Review = { revision: string | null; matches: Match[]; truncated: boolean; hasCoverage: boolean; chronicle?: ChronicleGroup[]; aiDraft?: AiChronicleDraft | null; chroniclePublished?: boolean };
const matchTypes = { leagueMatch: 'Liga de EA', friendlyMatch: 'Amistoso de EA', playoffMatch: 'Playoff de EA' } as const;

export function EaMatchReview({ clubId, callId, timezone, startsAt, openChronicle = false }: { clubId: string; callId: string; timezone: string; startsAt: string; openChronicle?: boolean }) {
  const language = useLanguage();
  const [expanded, setExpanded] = useState(openChronicle);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [draft, setDraft] = useState<{ revision: string | null; ids: string[] } | null>(null);
  const load = useCallback(async () => unwrap(await requireSupabase().rpc('read_call_up_ea_review', {
    p_club_id: clubId, p_call_up_id: callId,
  })) as unknown as Review, [clubId, callId]);
  const review = useResource(`ea-review:${clubId}:${callId}`, load, expanded);
  const data = review.data;
  const reviewed = Boolean(data?.revision);
  const initialIds = data?.matches.filter(m => reviewed ? m.selected : m.suggested).map(m => m.id) ?? [];
  const ids = draft && data && draft.revision === data.revision ? draft.ids : initialIds;
  const hasChanges = ids.length !== initialIds.length || ids.some(id => !initialIds.includes(id));
  const formatter = new Intl.DateTimeFormat(language, { timeZone: timezone, dateStyle: 'short', timeStyle: 'short' });

  async function save() {
    if (!data || pending.current || review.isLoading || review.error || (reviewed && !hasChanges)) return;
    pending.current = true;
    setBusy(true);
    setMessage(null);
    try {
      unwrap(await requireSupabase().rpc('save_call_up_ea_review', {
        p_club_id: clubId, p_call_up_id: callId, p_match_ids: ids,
        ...(data.revision ? { p_expected_revision: data.revision } : {}),
      }));
      setDraft(null);
      setMessage({ text: t('Selección de partidos guardada.'), error: false });
      review.reload();
    } catch (e) {
      if (e && typeof e === 'object' && 'code' in e && ['P0060', 'P0061'].includes(String(e.code))) {
        setDraft(null);
        setMessage({ text: t('La lista de partidos cambió. Revisa la selección actualizada.'), error: true });
        review.reload();
      } else setMessage({ text: t('No se pudo guardar la selección de partidos.'), error: true });
    } finally {
      setBusy(false);
      pending.current = false;
    }
  }

  if (!expanded) return <Button secondary label={t('Revisar partidos de EA')} onPress={() => setExpanded(true)} />;
  const hidden = !data || busy || hasChanges || review.isLoading || Boolean(review.error);
  const chronicle = data?.aiDraft
    ? hidden ? null : <AiChroniclePublication key={data.aiDraft.evidenceKey} report={data.aiDraft} clubId={clubId} callId={callId} published={Boolean(data.chroniclePublished)} refresh={review.reload} />
    : <EaChronicle hidden={hidden} key={callId} groups={data?.revision ? data.chronicle ?? [] : []} date={new Intl.DateTimeFormat(language, { timeZone: timezone, dateStyle: 'medium' }).format(new Date(startsAt))} />;
  return <>{openChronicle ? chronicle : null}<Card title={t('Partidos de EA de la convocatoria')}>
    <Body>{t('Se sugieren los partidos que coinciden con el horario. Puedes ajustar la selección antes de guardarla.')}</Body>
    {message ? <Message error={message.error}>{message.text}</Message> : null}
    {review.isLoading ? <Body>{t('Cargando…')}</Body> : null}
    {review.error ? <Message error>{t('No se pudieron cargar los partidos de EA.')}</Message> : null}
    {data && !review.isLoading ? <>
      {!data.matches.length ? <Body>{t(data.hasCoverage ? 'Todavía no hay partidos de EA guardados para esta convocatoria.' : 'No hay un club de EA vinculado para el horario de esta convocatoria.')}</Body> : null}
      {data.truncated ? <Message>{t('Se muestran como máximo 64 partidos.')}</Message> : null}
      {data.matches.map(match => {
        const selected = ids.includes(match.id);
        const when = formatter.format(new Date(match.played_at));
        const opponent = match.opponent || t('Rival');
        const score = match.goals_for === null || match.goals_against === null ? '—' : `${match.goals_for} – ${match.goals_against}`;
        const label = `${opponent} · ${score} · ${when}`;
        return <Pressable key={match.id} accessibilityRole="checkbox" aria-checked={selected} accessibilityState={{ checked: selected, disabled: busy }}
          accessibilityLabel={label} disabled={busy} style={[styles.match, selected && styles.selected]} onPress={() => {
            setMessage(null);
            setDraft({ revision: data.revision, ids: selected ? ids.filter(id => id !== match.id) : [...ids, match.id] });
          }}>
          <Text style={styles.label}>{selected ? '✓ ' : '○ '}{label}</Text>
          <Text style={styles.details}>{t(matchTypes[match.match_type])}{!match.suggested ? ` · ${t('Fuera del horario previsto')}` : ''}</Text>
        </Pressable>;
      })}
      {!!data.matches.length ? <>
        <Body>{t('Partidos seleccionados: {{count}} de {{total}}.', { count: ids.length, total: data.matches.length })}</Body>
        {hasChanges ? <Message>{t('Hay cambios sin guardar en la selección.')}</Message> : null}
        <Button label={t('Guardar selección de partidos')} disabled={busy || (reviewed && !hasChanges)} onPress={() => void save()} />
        {hasChanges ? <Button secondary label={t('Restablecer selección')} disabled={busy} onPress={() => { setDraft(null); setMessage(null); }} /> : null}
      </> : null}
    </> : null}
    <Button secondary label={t(review.error ? 'Reintentar' : 'Actualizar')} disabled={busy || review.isLoading} onPress={review.reload} />
  </Card>
  {!openChronicle ? chronicle : null}
  </>;
}
const styles = StyleSheet.create({
  match: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, minHeight: 48, padding: 10, gap: 3 },
  selected: { borderColor: colors.primary },
  label: { color: colors.text, fontSize: 15, fontWeight: '700' },
  details: { color: colors.muted, fontSize: 13 },
});

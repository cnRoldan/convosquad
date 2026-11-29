import { useCallback, useState } from 'react';
import { Linking } from 'react-native';
import { Body, Button, Card } from '@/components/ui';
import { useAuth } from '@/features/auth/auth-context';
import { t, intlLocale, useLanguage } from '@/features/i18n/runtime';
import { useResource } from '@/hooks/use-resource';
import { requireSupabase } from '@/lib/supabase';

type Match = { id: string; opponent: string; goalsFor: number; goalsAgainst: number };
type Relay = { id: string; name: string; organizer: string; day: string; sourceUrl: string; matches: Match[] };
const official = /^https:\/\/transferplay\.app\/en\/organizations\/[a-z0-9-]+\/leagues\/[a-z0-9-]+\/[a-z0-9-]+$/;

export function RelaysSection({ clubId, eaId, revision }: { clubId: string | undefined; eaId: string | undefined; revision: number }) {
  useLanguage();
  const { session } = useAuth();
  const [expanded, setExpanded] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!clubId) return [];
    const { data, error } = await requireSupabase().rpc('read_club_tournament_record', {
      p_club_id: clubId, ...(eaId ? { p_ea_club_id: eaId } : {}),
    });
    if (error) throw error;
    return ((data as { tournaments?: Relay[] } | null)?.tournaments ?? [])
      .filter(relay => /\brel[aá]mpagos?\b/i.test(relay.name));
  }, [clubId, eaId]);
  const result = useResource(`relays:${session?.user.id}:${clubId}:${eaId}:${revision}`, load, Boolean(session && clubId));
  const day = new Intl.DateTimeFormat(intlLocale(), { dateStyle: 'medium', timeZone: 'UTC' });
  return <>
    <Card title={t('Relámpagos')}>
      <Body>{t('Torneos verificados del club. Una inscripción no confirma rivales ni horarios.')}</Body>
      {result.isLoading && !result.data ? <Body>{t('Cargando histórico…')}</Body> : null}
      {result.error ? <><Body>{t('No se pudieron cargar los relámpagos.')}</Body><Button secondary label="Reintentar" onPress={result.reload} /></> : null}
      {!result.isLoading && !result.error && !result.data?.length ? <Body>{t('Todavía no hay relámpagos verificados para este club.')}</Body> : null}
    </Card>
    {result.data?.map(relay => <Card key={relay.id} title={relay.name}>
      <Body>{relay.organizer} · {day.format(new Date(relay.day))}</Body>
      {relay.matches.length ? <Button secondary label="Ver resultados oficiales"
        accessibilityLabel={`${t('Ver resultados oficiales')}: ${relay.name}`} expanded={expanded === relay.id}
        onPress={() => setExpanded(current => current === relay.id ? null : relay.id)} /> : null}
      {expanded === relay.id ? relay.matches.map(match => <Body key={match.id}>{match.goalsFor}–{match.goalsAgainst} · {match.opponent}</Body>) : null}
      {official.test(relay.sourceUrl) ? <Button secondary label="Ver torneo en TransferPlay" onPress={() => { void Linking.openURL(relay.sourceUrl).catch(() => undefined); }} /> : null}
    </Card>)}
  </>;
}

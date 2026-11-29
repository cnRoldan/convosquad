import { useCallback, useState } from 'react';
import { Linking } from 'react-native';
import { Body, Button, Card } from '@/components/ui';
import { useAuth } from '@/features/auth/auth-context';
import { t, intlLocale, useLanguage } from '@/features/i18n/runtime';
import { useResource } from '@/hooks/use-resource';
import { requireSupabase } from '@/lib/supabase';
import { isRelayTournament } from './model';

type Match = { id: string; opponent: string; goalsFor: number; goalsAgainst: number };
type RelayFixture = { id: string; opponent: string; kickoffAt: string };
type RelaySchedule = {
  name: string; organizer: string; day: string; sourceUrl: string; groupName: string | null;
  semifinalAt: string | null; finalAt: string | null; fixtures: RelayFixture[];
};
type Relay = { id: string; name: string; organizer: string; day: string; sourceUrl: string; matches: Match[] };
const official = /^https:\/\/transferplay\.app\/en\/organizations\/[a-z0-9-]+\/leagues\/[a-z0-9-]+\/[a-z0-9-]+$/;

export function RelaysSection({ scope, clubId, eaId, revision, timeZone }: { scope: string; clubId: string | undefined; eaId: string | undefined; revision: number; timeZone: string | undefined }) {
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
      .filter(relay => isRelayTournament(relay.name));
  }, [clubId, eaId]);
  const result = useResource(`relays:${scope}:${revision}`, load, Boolean(session && clubId));
  const loadSchedules = useCallback(async () => {
    if (!clubId) return [];
    const { data, error } = await requireSupabase().rpc('read_club_relay_schedules', { p_club_id: clubId });
    if (error) throw error;
    return (data ?? []) as RelaySchedule[];
  }, [clubId]);
  const schedules = useResource(`relay-schedules:${scope}:${revision}`, loadSchedules, Boolean(session && clubId));
  const day = new Intl.DateTimeFormat(intlLocale(), { dateStyle: 'medium', timeZone: 'UTC' });
  const kickoff = new Intl.DateTimeFormat(intlLocale(), { timeStyle: 'short', timeZone });
  const confirmed = schedules.data ?? [];
  const historical = result.data ?? [];
  const scheduledSources = new Set(confirmed.map(relay => relay.sourceUrl));

  function results(relay: Relay | undefined) {
    if (!relay?.matches.length) return null;
    return <>
      <Button secondary label="Ver resultados oficiales" accessibilityLabel={`${t('Ver resultados oficiales')}: ${relay.name}`}
        expanded={expanded === relay.id} onPress={() => setExpanded(current => current === relay.id ? null : relay.id)} />
      {expanded === relay.id ? relay.matches.map(match => <Body key={match.id}>{match.goalsFor}–{match.goalsAgainst} · {match.opponent}</Body>) : null}
    </>;
  }
  function source(url: string) {
    return official.test(url) ? <Button secondary label="Ver torneo en TransferPlay" onPress={() => { void Linking.openURL(url).catch(() => undefined); }} /> : null;
  }
  return <>
    <Card title={t('Relámpagos')}>
      <Body>{t('Calendarios y resultados verificados del club. Una inscripción no confirma rivales ni horarios.')}</Body>
      {(result.isLoading && !result.data) || (schedules.isLoading && !schedules.data) ? <Body>{t('Cargando relámpagos…')}</Body> : null}
      {result.error || schedules.error ? <><Body>{t('No se pudieron cargar todos los relámpagos.')}</Body>
        <Button secondary label="Reintentar" onPress={() => { if (result.error) result.reload(); if (schedules.error) schedules.reload(); }} /></> : null}
      {!result.isLoading && !schedules.isLoading && !result.error && !schedules.error && !historical.length && !confirmed.length
        ? <Body>{t('Todavía no hay relámpagos verificados para este club.')}</Body> : null}
    </Card>
    {confirmed.map(relay => {
      const record = historical.find(item => item.sourceUrl === relay.sourceUrl);
      return <Card key={relay.sourceUrl} title={relay.name}>
        <Body>{relay.organizer} · {day.format(new Date(relay.day))}{relay.groupName ? ` · ${t('Grupo {{n}}', { n: relay.groupName })}` : ''}</Body>
        <Body>{t('Calendario confirmado')}{' · '}{timeZone ? t('Hora del club: {{zone}}', { zone: timeZone }) : t('Tu hora local')}</Body>
        {relay.fixtures.map(fixture => <Body key={fixture.id}>{kickoff.format(new Date(fixture.kickoffAt))} · {fixture.opponent}</Body>)}
        {relay.semifinalAt || relay.finalAt ? <>
          <Body>{t('Horarios previstos de eliminatorias (si el club se clasifica)')}</Body>
          {relay.semifinalAt ? <Body>{t('Semifinales: {{time}}', { time: kickoff.format(new Date(relay.semifinalAt)) })}</Body> : null}
          {relay.finalAt ? <Body>{t('Final: {{time}}', { time: kickoff.format(new Date(relay.finalAt)) })}</Body> : null}
        </> : null}
        {results(record)}
        {source(relay.sourceUrl)}
      </Card>;
    })}
    {historical.filter(relay => !scheduledSources.has(relay.sourceUrl)).map(relay => <Card key={relay.id} title={relay.name}>
      <Body>{relay.organizer} · {day.format(new Date(relay.day))}</Body>
      {results(relay)}
      {source(relay.sourceUrl)}
    </Card>)}
  </>;
}

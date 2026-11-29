import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { Linking, Text } from 'react-native';
import { Body, Button, Card, Heading, Screen } from '@/components/ui';
import { useAuth } from '@/features/auth/auth-context';
import { useClub } from '@/features/clubs/club-context';
import { t, useLanguage } from '@/features/i18n/runtime';
import { useResource } from '@/hooks/use-resource';
import { requireSupabase } from '@/lib/supabase';
import { colors } from '@/theme';
import { ClubTournamentRecord } from './tournament-record';
import { DashboardClubRecords } from './dashboard';

const labels = { season_xi: 'Once de la Temporada', month_xi: 'Once del Mes', week_xi: 'Once de la Semana' } as const;
type Award = { id: string; kind: keyof typeof labels; league: string; season: number; period: string; players: string[]; source: string };
const sourceUrl = /^https:\/\/(?:pbs\.twimg\.com\/media\/[a-zA-Z0-9_-]{1,100}\.(?:jpg|png)|x\.com\/VPG_Spain\/status\/\d{1,25})$/;

function PlayerAwards({ clubId, accountId }: { clubId: string; accountId: string }) {
  const load = useCallback(async () => {
    const { data, error } = await requireSupabase().rpc('read_club_vpg_awards', { p_club_id: clubId });
    if (error) throw error;
    return (data ?? []) as Award[];
  }, [clubId]);
  const result = useResource(`club-vpg-awards:${accountId}:${clubId}`, load);
  const { reload } = result;
  useFocusEffect(useCallback(() => reload(), [reload]));
  if (result.error) return <Card title={t('Reconocimientos de VPG')}><Body>{t('No se pudieron cargar los reconocimientos de VPG.')}</Body><Button secondary label="Reintentar" onPress={reload} /></Card>;
  if (result.isLoading && !result.data) return <Card title={t('Reconocimientos de VPG')}><Body>{t('Cargando…')}</Body></Card>;
  if (!result.data?.length) return <Card title={t('Reconocimientos de VPG')}><Body>{t('Todavía no hay reconocimientos individuales verificados.')}</Body></Card>;
  return <>
    {result.data.map(award => <Card key={award.id} title={t(labels[award.kind])}>
      <Body>VPG · {award.league} · {t('Temporada {{n}}', { n: award.season })}{award.kind !== 'season_xi' ? ` · ${award.period}` : ''}</Body>
      <Text style={{ color: colors.primary, fontWeight: '700' }}>{award.players.join(' · ')}</Text>
      {sourceUrl.test(award.source) ? <Button secondary label="Ver publicación oficial de VPG" onPress={() => { void Linking.openURL(award.source).catch(() => undefined); }} /> : null}
    </Card>)}
  </>;
}

export function ClubAwardsScreen() {
  useLanguage();
  const { activeClub } = useClub();
  const { session, isDemo } = useAuth();
  return <Screen headerShown>
    <Heading title={t('Palmarés y récords')} subtitle={activeClub?.name ?? ''} />
    {activeClub && session && !isDemo ? <>
      <PlayerAwards clubId={activeClub.id} accountId={session.user.id} />
      <ClubTournamentRecord clubId={activeClub.id} accountId={session.user.id} />
      <DashboardClubRecords clubId={activeClub.id} includeHonour={false} />
    </> : <Body>{t('El histórico real está disponible en tu club al iniciar sesión.')}</Body>}
  </Screen>;
}

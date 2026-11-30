import { Platform } from 'react-native';
import { Body, Card, Heading, Screen } from '@/components/ui';
import { AnalystPilot } from '@/features/analyst/pilot';
import { useAuth } from '@/features/auth/auth-context';
import { useClub } from '@/features/clubs/club-context';
import { t, useLanguage } from '@/features/i18n/runtime';

export default function AnalystScreen() {
  useLanguage();
  const { activeClub } = useClub();
  const { session, isDemo } = useAuth();
  return <Screen>
    <Heading title={t('Analista')} subtitle={activeClub?.name ?? t('Tu club')} />
    {Platform.OS === 'web' && activeClub && session && !isDemo
      ? <AnalystPilot key={`${session.user.id}:${activeClub.id}`} clubId={activeClub.id} timezone={activeClub.timezone} />
      : <Card title={t('En desarrollo')}><Body>{t('Aquí podrás hacer preguntas sobre los partidos, las estadísticas y la evolución de tu equipo. El chat aún no está disponible.')}</Body></Card>}
  </Screen>;
}

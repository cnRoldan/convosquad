import { ClubAnalyticsGate } from '@/features/clubs/premium-analytics';
import { Body, Card, Heading, Screen } from '@/components/ui';
import { useClub } from '@/features/clubs/club-context';
import { t, useLanguage } from '@/features/i18n/runtime';

export default function AnalystScreen() {
  useLanguage();
  const { activeClub } = useClub();
  return <ClubAnalyticsGate title={t("Analista")}><Screen>
    <Heading title={t('Analista')} subtitle={activeClub?.name ?? t('Tu club')} />
    <Card title={t('En desarrollo')}>
      <Body>{t('Aquí podrás hacer preguntas sobre los partidos, las estadísticas y la evolución de tu equipo. El chat aún no está disponible.')}</Body>
    </Card>
  </Screen></ClubAnalyticsGate>;
}

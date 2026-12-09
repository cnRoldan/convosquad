import { useState } from 'react';
import { Body, Card, Heading, Options, Screen } from '@/components/ui';
import { useClub } from '@/features/clubs/club-context';
import { useAuth } from '@/features/auth/auth-context';
import { useClubAnalyticsAccess } from '@/features/clubs/premium-analytics';
import { ChronicleHistory } from '@/features/call-ups/chronicle-history';
import { t, useLanguage } from '@/features/i18n/runtime';

export default function AnalystScreen() {
  useLanguage();
  const [tab,setTab]=useState<'chat'|'chronicles'>('chat');
  const { activeClub } = useClub();
  const { session,isDemo } = useAuth();
  const options = <Options asTabs value={tab} onChange={setTab}
    options={[{value:'chat',label:t('Chat')},{value:'chronicles',label:t('Crónicas')}]} />;
  const access=useClubAnalyticsAccess();
  return <Screen>
    <Heading title={t('Analista')} subtitle={activeClub?.name ?? t('Tu club')} />
    {options}
    {tab==='chat' ? <Card title={t('En desarrollo')}>
      <Body>{t('Aquí podrás hacer preguntas sobre los partidos, las estadísticas y la evolución de tu equipo. El chat aún no está disponible.')}</Body>
    </Card> : isDemo ? <ChronicleHistory demo />
      : access.data===true && activeClub?.id && session ? <ChronicleHistory key={`${session.user.id}:${activeClub.id}`} clubId={activeClub.id} />
      : <Body>{t(access.isLoading ? 'Comprobando acceso Prémium…' : access.error ? 'No se pudo comprobar el acceso Prémium.' :
        'Disponible para todos los miembros de un club con Prémium activo.')}</Body>}
  </Screen>;
}

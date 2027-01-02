import { useState } from 'react';
import { Body, Card, Heading, Options, Screen } from '@/components/ui';
import { useClub } from '@/features/clubs/club-context';
import { useAuth } from '@/features/auth/auth-context';
import { useClubAnalyticsAccess } from '@/features/clubs/premium-analytics';
import { ChronicleHistory } from '@/features/call-ups/chronicle-history';
import { ClubMatchChat } from '@/features/analyst/club-match-chat';
import { MatchChatPanel } from '@/features/analyst/match-chat-panel';
import { analystDemoData } from '@/features/analyst/demo-data';
import { t, useLanguage } from '@/features/i18n/runtime';

export default function AnalystScreen() {
  useLanguage();
  const [tab,setTab]=useState<'chat'|'chronicles'>('chat');
  const { activeClub, currentMembership } = useClub();
  const { session,isDemo } = useAuth();
  const options = <Options asTabs value={tab} onChange={setTab}
    options={[{value:'chat',label:t('Chat')},{value:'chronicles',label:t('Crónicas')}]} />;
  const access=useClubAnalyticsAccess();
  const demoChat=isDemo&&process.env.EXPO_PUBLIC_CHRONICLE_PREVIEW==='1';
  const realChat=process.env.EXPO_PUBLIC_ANALYST_ARCHIVE_PILOT==='1'&&access.data===true&&activeClub&&activeClub.id===process.env.EXPO_PUBLIC_ANALYST_PILOT_CLUB_ID&&currentMembership?.role==='admin'&&session&&!isDemo;
  const chatLayout=tab==='chat'&&Boolean(demoChat||realChat);
  const title=<><Heading title={t('Analista')} subtitle={activeClub?.name ?? t('Tu club')} />{options}</>;
  return <Screen fill={tab==='chat'} keyboardFixed={chatLayout} keyboardFixedHeader={chatLayout?title:undefined}>
    {!chatLayout?title:null}
    {tab==='chat' ? (demoChat ? <MatchChatPanel data={analystDemoData} />
    : realChat&&activeClub&&session
      ? <ClubMatchChat key={`${session.user.id}:${activeClub.id}`} clubId={activeClub.id} userId={session.user.id} timezone={activeClub.timezone} />
      : <Card title={t('En desarrollo')}>
      <Body>{t('Aquí podrás hacer preguntas sobre los partidos, las estadísticas y la evolución de tu equipo. El chat aún no está disponible.')}</Body>
    </Card>) : isDemo ? <ChronicleHistory demo />
      : access.data===true && activeClub?.id && session ? <ChronicleHistory key={`${session.user.id}:${activeClub.id}`} clubId={activeClub.id} />
      : <Body>{t(access.isLoading ? 'Comprobando acceso Prémium…' : access.error ? 'No se pudo comprobar el acceso Prémium.' :
        'Disponible para todos los miembros de un club con Prémium activo.')}</Body>}
  </Screen>;
}

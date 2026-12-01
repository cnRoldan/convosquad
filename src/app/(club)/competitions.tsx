import { ClubAnalyticsGate } from '@/features/clubs/premium-analytics';
import { useAuth } from '@/features/auth/auth-context';
import { useClub } from '@/features/clubs/club-context';
import { CompetitionsScreen } from '@/features/competitions/screen';
import { EaClubCompetitions } from '@/features/competitions/ea-link';
export default function CompetitionsRoute() {
  const { session, isDemo } = useAuth();
  const { activeClub, currentMembership } = useClub();
  if (isDemo) return <CompetitionsScreen scope="demo:competitions" clubName="WABI SABI" preview exampleMode />;
  return <ClubAnalyticsGate title="Competiciones"><EaClubCompetitions scope={`${session?.user.id}:${activeClub?.id}`} {...(activeClub ? { clubId: activeClub.id, clubTimeZone: activeClub.timezone } : {})} clubName={activeClub?.name ?? ''} admin={currentMembership?.role === 'admin'} /></ClubAnalyticsGate>;
}

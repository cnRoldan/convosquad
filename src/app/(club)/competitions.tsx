import { useAuth } from '@/features/auth/auth-context';
import { useClub } from '@/features/clubs/club-context';
import { EaClubCompetitions } from '@/features/competitions/ea-link';
export default function CompetitionsRoute() {
  const { session, isDemo } = useAuth();
  const { activeClub, currentMembership } = useClub();
  return <EaClubCompetitions scope={`${isDemo ? 'demo' : session?.user.id}:${activeClub?.id}`} {...(activeClub ? { clubId: activeClub.id, clubTimeZone: activeClub.timezone } : {})} clubName={activeClub?.name ?? ''} admin={currentMembership?.role === 'admin'} preview={isDemo} />;
}

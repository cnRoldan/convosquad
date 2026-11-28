import { useAuth } from '@/features/auth/auth-context';
import { useClub } from '@/features/clubs/club-context';
import { CompetitionsScreen } from '@/features/competitions/screen';
export default function CompetitionsRoute() {
  const { session, isDemo } = useAuth();
  const { activeClub } = useClub();
  return <CompetitionsScreen scope={`${isDemo ? 'demo' : session?.user.id}:${activeClub?.id}`} clubName={activeClub?.name ?? ''} />;
}

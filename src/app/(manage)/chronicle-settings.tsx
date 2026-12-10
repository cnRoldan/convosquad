import { t } from '@/features/i18n/runtime';
import { ChroniclePreferences } from '@/features/call-ups/chronicle-preferences';
import { useClub } from '@/features/clubs/club-context';
import { ClubAnalyticsGate } from '@/features/clubs/premium-analytics';
import { useAuth } from '@/features/auth/auth-context';

export default function ChronicleSettings() {
  const { activeClub } = useClub();
  const { isDemo, session } = useAuth();
  if (!activeClub) return null;
  if (isDemo) return <ChroniclePreferences demo clubName={activeClub.name} />;
  return <ClubAnalyticsGate title={t('Configuración de la IA')}>
    <ChroniclePreferences key={`${session?.user.id}:${activeClub.id}`} clubId={activeClub.id} clubName={activeClub.name} />
  </ClubAnalyticsGate>;
}

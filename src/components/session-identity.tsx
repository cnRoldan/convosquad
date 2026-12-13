import type { RefObject } from 'react';
import { useLanguage } from '@/features/i18n/runtime';
import { LanguageSelector } from '@/features/i18n/language-selector';
import { useSegments } from 'expo-router';
import { ClubMenu } from './club-menu';
import { clubTabFrame } from './club-tab-frame';
import { StyleSheet, View } from 'react-native';
import { useAuth } from '@/features/auth/auth-context';
import { useClub } from '@/features/clubs/club-context';
import { eaIdPattern } from '@/features/auth/ea-account';
import { SessionMenu } from './session-menu';

export function SessionIdentity({ openMenuRef, menuVisibleRef }: { openMenuRef?: RefObject<(() => void) | null> | undefined; menuVisibleRef?: RefObject<boolean> | undefined }) {
  useLanguage();
  const { session, isDemo } = useAuth();
  const segments = useSegments();
  const { accountEaId, activeClub } = useClub();
  const username: unknown = session?.user.user_metadata.username;
  const eaId = accountEaId ?? (typeof username === 'string' && eaIdPattern.test(username) ? username : null);
  if (!session || isDemo || !eaId) return null;
  return <View testID="club-tab-header" style={styles.row}>
    <View>{activeClub && segments.some(segment => segment === '(club)' || segment === '(manage)') ? <ClubMenu key={activeClub.id} clubId={activeClub.id} crest={activeClub.crestPath} name={activeClub.name} openMenuRef={openMenuRef} menuVisibleRef={menuVisibleRef} /> : null}</View>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 }}><SessionMenu eaId={eaId} /><LanguageSelector /></View>
  </View>;
}

const styles = StyleSheet.create({
  row: { ...clubTabFrame, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, paddingTop: 8, paddingBottom: 4 },
});

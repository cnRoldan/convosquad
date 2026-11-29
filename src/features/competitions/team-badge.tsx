import { createContext, useContext, useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { colors } from '@/theme';
import { isVpgLogoUrl, teamInitials } from './vpg-logo.mjs';

export const TeamBadgeRetryContext = createContext(0);

export function TeamBadge({ name, logoUrl, size = 32 }: { name: string; logoUrl?: string | null | undefined; size?: number }) {
  const revision = useContext(TeamBadgeRetryContext);
  // Retry failed URLs after a refresh without resetting already visible crests.
  const [failure, setFailure] = useState<{ url: string; revision: number } | null>(null);
  const validLogo = isVpgLogoUrl(logoUrl) && !(failure?.url === logoUrl && failure.revision === revision);
  return <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden
    style={[styles.badge, { width: size, height: size, borderRadius: Math.round(size * 0.27) }]}>
    {validLogo
      ? <Image source={{ uri: logoUrl }} style={styles.logo} resizeMode="contain" onError={() => setFailure({ url: logoUrl, revision })} />
      : <Text style={[styles.initials, { fontSize: Math.round(size * 0.39) }]} allowFontScaling={false}>{teamInitials(name)}</Text>}
  </View>;
}
const styles = StyleSheet.create({
  badge: { alignItems: 'center', justifyContent: 'center', flexShrink: 0, overflow: 'hidden', backgroundColor: colors.background, borderWidth: 1, borderColor: colors.border },
  logo: { width: '85%', height: '85%' },
  initials: { color: colors.primary, fontWeight: '800' },
});

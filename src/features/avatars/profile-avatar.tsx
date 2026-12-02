import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors } from '@/theme';
import { avatarUri } from './service';

export function ProfileAvatar({ name, jpeg, size }: { name: string; jpeg?: string | null | undefined; size: number }) {
  const [failed, setFailed] = useState<string | null>(null);
  const uri = avatarUri(jpeg);
  const initials = name.trim().split(/[\s_-]+/, 2).map(part => [...part][0]).join('').toLocaleUpperCase() || '•';
  return <View style={[styles.circle, { width: size, height: size, borderRadius: size / 2 }]}
    testID="profile-avatar" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
    {uri && uri !== failed
      ? <Image source={{ uri }} style={styles.image} contentFit="cover" cachePolicy="none" onError={() => setFailed(uri)} />
      : <Text style={[styles.initials, { fontSize: Math.round(size * .36) }]}>{initials}</Text>}
  </View>;
}

const styles = StyleSheet.create({
  circle: { backgroundColor: colors.background, borderWidth: 1, borderColor: colors.border, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  image: { width: '100%', height: '100%' },
  initials: { color: colors.muted, fontWeight: '700' },
});

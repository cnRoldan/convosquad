import { t, useLanguage } from '@/features/i18n/runtime';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { IconButton } from '@/components/icon-button';
import { ReorderButtons } from '@/components/reorder-buttons';
import { jerseyAccessibilityLabel, jerseyLabel } from './jersey';
import type { ReactNode } from 'react';
import { colors } from '@/theme';
import { ProfileAvatar } from '@/features/avatars/profile-avatar';
import { AvatarViewer } from '@/features/avatars/avatar-viewer';
import { avatarUri } from '@/features/avatars/service';

export function PlayerCard({ player, actions, notificationBadge, avatar }: {
  player: { eaId: string; jerseyNumber: number | null; userId: string | null };
  notificationBadge?: ReactNode;
  avatar?: string | undefined;
  actions?: { first: boolean; last: boolean; orderingDisabled: boolean; disabled: boolean; move: (direction: -1 | 1) => void; edit: () => void; remove: () => void };
}) {
  useLanguage();
  const [preview, setPreview] = useState(false);
  const photo = Boolean(player.userId && avatarUri(avatar));
  return <View style={styles.card}>
    <View style={styles.header}>
      <View style={styles.details}>
        <Text style={styles.name}>{player.eaId}</Text>
        <Text style={styles.meta}><Text accessibilityLabel={jerseyAccessibilityLabel(player.jerseyNumber)}>{jerseyLabel(player.jerseyNumber)}</Text> · {player.userId ? t("Registrado") : t("Sin registrar")}</Text>
      </View>
      {photo ? <Pressable accessibilityRole="button" accessibilityLabel={t('Ampliar foto de {{v0}}', { v0: player.eaId })} onPress={() => setPreview(true)}>
        <ProfileAvatar name={player.eaId} jpeg={avatar} size={44} />
      </Pressable> : <ProfileAvatar name={player.eaId} jpeg={avatar} size={44} />}
    </View>
    {preview && photo && player.userId ? <AvatarViewer key={player.userId} userId={player.userId} name={player.eaId} close={() => setPreview(false)} /> : null}
    {actions ? <View style={styles.actions}>
      <ReorderButtons label={player.eaId} first={actions.first} last={actions.last} disabled={actions.orderingDisabled || actions.disabled} move={actions.move} />
      <IconButton icon="edit" label={t("Editar {{v0}}", { v0: player.eaId })} disabled={actions.disabled} onPress={actions.edit} />
      <IconButton icon="trash" label={t("Quitar de la plantilla a {{v0}}", { v0: player.eaId })} danger disabled={actions.disabled} onPress={actions.remove} />
      {notificationBadge}
    </View> : null}
  </View>;
}

const styles = StyleSheet.create({
  card: { flexDirection: 'column', alignItems: 'stretch', gap: 12, borderColor: colors.border, borderWidth: 1, borderRadius: 14, padding: 12 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  details: { flex: 1, minWidth: 0, gap: 4 },
  name: { color: colors.text, fontSize: 16, fontWeight: '700' },
  meta: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
});

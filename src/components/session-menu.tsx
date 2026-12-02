import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconGlyph } from './icon-button';
import { t, useLanguage } from '@/features/i18n/runtime';
import { useSessionLogout } from '@/features/auth/use-session-logout';
import { logoutErrorMessage } from '@/features/auth/logout';
import { colors } from '@/theme';
import { useAuth } from '@/features/auth/auth-context';
import { ProfileAvatar } from '@/features/avatars/profile-avatar';
import { AvatarEditor } from '@/features/avatars/avatar-editor';
import { useProfileAvatars } from '@/features/avatars/use-profile-avatars';
import { DismissedMenuAction } from './dismissed-menu-action';

export function SessionMenu({ eaId }: { eaId: string }) {
  useLanguage();
  const trigger = useRef<View>(null);
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { logout, isSigningOut } = useSessionLogout();
  const userId = useAuth().session?.user.id;
  const avatars = useProfileAvatars(userId, 'session', [userId ?? null]);
  const avatar = userId ? avatars.data?.[userId] : undefined;
  const [avatarEditorFor, setAvatarEditorFor] = useState<string | null>(null);
  const [anchor, setAnchor] = useState<{ top: number; right: number } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [closingForAction, setClosingForAction] = useState(false);
  const [error, setError] = useState('');
  const dismissal = useRef(new DismissedMenuAction());
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    const queue = new DismissedMenuAction();
    dismissal.current = queue;
    return () => { mounted.current = false; queue.dispose(); };
  }, []);
  // Android does not deliver Modal.onDismiss. Hide its dialog without an exit
  // animation, then defer the action until the visibility update has committed.
  useEffect(() => {
    if (Platform.OS !== 'android' || menuOpen) return;
    const frame = requestAnimationFrame(() => dismissal.current.dismissed());
    return () => cancelAnimationFrame(frame);
  }, [menuOpen]);
  const menuWidth = Math.min(220, width - 32);
  function open() {
    setError('');
    trigger.current?.measureInWindow((x, y, triggerWidth, triggerHeight) => {
      setAnchor({
        top: Math.max(insets.top + 8, Math.min(y + triggerHeight + 6, height - insets.bottom - 288)),
        right: Math.max(16, Math.min(width - x - triggerWidth, width - menuWidth - 16)),
      });
      setMenuOpen(true);
    });
  }
  // Keep the measured position while the modal finishes its exit animation.
  function close() { setMenuOpen(false); }
  function dismissThen(action: () => void) {
    if (closingForAction || isSigningOut || !dismissal.current.enqueue(action)) return;
    setClosingForAction(true);
    close();
  }
  async function leave() {
    setError('');
    try { await logout(); }
    catch (cause) {
      if (mounted.current) {
        setError(t(logoutErrorMessage(cause)));
        setClosingForAction(false);
        setMenuOpen(true);
      }
    }
  }
  return <>
    <Pressable ref={trigger} accessibilityRole="button" accessibilityLabel={t('Sesión iniciada como {{v0}}', { v0: eaId })}
      accessibilityState={{ expanded: menuOpen, disabled: isSigningOut || closingForAction }} disabled={isSigningOut || closingForAction}
      onPress={open} style={({ pressed }) => [styles.badge, pressed && styles.pressed]}>
      <Text numberOfLines={1} ellipsizeMode="tail" style={styles.identity}>ID: {eaId}</Text>
      <ProfileAvatar name={eaId} jpeg={avatar} size={26} />
    </Pressable>
    <Modal visible={menuOpen} transparent animationType={Platform.OS === 'android' && closingForAction ? 'none' : 'fade'} statusBarTranslucent navigationBarTranslucent onRequestClose={close} onDismiss={() => dismissal.current.dismissed()}>
      <View style={styles.overlay} accessibilityViewIsModal onAccessibilityEscape={close}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('Cerrar')} style={StyleSheet.absoluteFill} onPress={close} />
        <View accessibilityRole="menu" style={[styles.menu, { width: menuWidth, top: anchor?.top, right: anchor?.right }]}>
          {userId ? <Pressable accessibilityRole="menuitem" accessibilityLabel={t('Foto de perfil')} disabled={isSigningOut || closingForAction}
            style={({ pressed }) => [styles.item, pressed && styles.pressed]}
            onPress={() => dismissThen(() => { setClosingForAction(false); setAvatarEditorFor(userId); })}>
            <IconGlyph icon="profile" color={colors.primary} />
            <Text style={styles.itemText}>{t('Foto de perfil')}</Text>
          </Pressable> : null}
          <Pressable accessibilityRole="menuitem" accessibilityLabel={t('Cambiar mi ID de EA')} disabled={isSigningOut || closingForAction}
            style={({ pressed }) => [styles.item, pressed && styles.pressed]} onPress={() => dismissThen(() => { setClosingForAction(false); router.push('/change-ea-id'); })}>
            <IconGlyph icon="edit" color={colors.primary} />
            <Text style={styles.itemText}>{t('Cambiar mi ID de EA')}</Text>
          </Pressable>
          <Pressable accessibilityRole="menuitem" accessibilityLabel={t('Cerrar sesión')} disabled={isSigningOut || closingForAction} accessibilityState={{ disabled: isSigningOut || closingForAction, busy: isSigningOut || closingForAction }}
            style={({ pressed }) => [styles.item, pressed && styles.pressed]} onPress={() => dismissThen(() => { void leave(); })}>
            <View style={styles.iconSlot} aria-hidden>{isSigningOut ? <ActivityIndicator size="small" color={colors.primary} /> : <IconGlyph icon="logout" color={colors.primary} />}</View>
            <Text style={styles.itemText}>{t('Cerrar sesión')}</Text>
          </Pressable>
          {Platform.OS !== 'web' ? <Pressable accessibilityRole="menuitem" disabled={isSigningOut || closingForAction} style={styles.item} onPress={() => dismissThen(() => { setClosingForAction(false); router.push('/biometrics'); })}><IconGlyph icon="biometric" color={colors.primary} /><Text style={styles.itemText}>Acceso biométrico</Text></Pressable> : null}
          <Pressable accessibilityRole="menuitem" accessibilityLabel={t('Eliminar mi cuenta')} disabled={isSigningOut || closingForAction}
            style={({ pressed }) => [styles.item, pressed && styles.pressed]}
            onPress={() => dismissThen(() => { setClosingForAction(false); router.push('/delete-account'); })}>
            <IconGlyph icon="trash" color={colors.danger} />
            <Text style={[styles.itemText, styles.danger]}>{t('Eliminar mi cuenta')}</Text>
          </Pressable>
          {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        </View>
      </View>
    </Modal>
    {userId && avatarEditorFor === userId ? <AvatarEditor key={userId} userId={userId} name={eaId} existing={avatar} close={() => setAvatarEditorFor(null)} /> : null}
  </>;
}

const styles = StyleSheet.create({
  badge: { maxWidth: '85%', flexShrink: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 7, justifyContent: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 6 },
  identity: { minWidth: 0, flexShrink: 1, color: colors.primary, fontSize: 13, fontWeight: '600' },
  overlay: { flex: 1 },
  menu: { position: 'absolute', padding: 4, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, boxShadow: '0 4px 16px rgba(0,0,0,0.25)' },
  item: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 8 },
  iconSlot: { width: 20, height: 20, alignItems: 'center', justifyContent: 'center' },
  itemText: { color: colors.text, fontSize: 14, fontWeight: '600', flexShrink: 1 },
  pressed: { backgroundColor: '#243622' },
  error: { color: colors.danger, fontSize: 13, padding: 12 },
  danger: { color: colors.danger },
});

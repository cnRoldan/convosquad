import { router, usePathname, type Href } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ClubCrest } from '@/features/clubs/club-crest';
import { useClub } from '@/features/clubs/club-context';
import { useRequests } from '@/features/join-requests/requests-context';
import { t, useLanguage } from '@/features/i18n/runtime';
import { useResource } from '@/hooks/use-resource';
import { requireSupabase } from '@/lib/supabase';
import { colors } from '@/theme';
import { DismissedMenuAction } from './dismissed-menu-action';
import { IconButton } from './icon-button';
import { AppVersion } from './app-version';

const clubTabs = ['/home', '/roster', '/call-up', '/competitions', '/analyst'] as const;
export function ClubMenu({ clubId, name, crest }: { clubId: string; name: string; crest: string | null | undefined }) {
  useLanguage();
  const { currentMembership, activeClub } = useClub();
  const { incoming } = useRequests();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const [navigating, setNavigating] = useState(false);
  const trigger = useRef<View>(null);
  const queue = useRef(new DismissedMenuAction());
  const admin = currentMembership?.clubId === clubId && currentMembership.role === 'admin';
  const showPerformance = admin || (currentMembership?.clubId === clubId && (activeClub?.ratingsVisibility === 'members' || activeClub?.ratingsVisibility === 'self'));
  const loadLinks = useCallback(async () => {
    const { data, error } = await requireSupabase().rpc('list_player_link_requests', { p_club_id: clubId });
    if (error) throw error;
    return Array.isArray(data) ? data.length : 0;
  }, [clubId]);
  // The menu loads private link requests only when opened by a captain.
  const links = useResource(`club-menu-links:${clubId}`, loadLinks, Boolean(open && admin));
  const pending = incoming.filter(request => request.club_id === clubId).length + (links.data ?? 0);
  useEffect(() => {
    const next = new DismissedMenuAction();
    queue.current = next;
    return () => next.dispose();
  }, []);
  useEffect(() => {
    if (Platform.OS !== 'android' || open) return;
    const frame = requestAnimationFrame(() => queue.current.dismissed());
    return () => cancelAnimationFrame(frame);
  }, [open]);
  const close = useCallback(() => {
    setOpen(false);
    if (Platform.OS === 'web') requestAnimationFrame(() => trigger.current?.focus());
  }, []);
  useEffect(() => {
    if (Platform.OS !== 'web' || !open) return;
    function keydown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      close();
    }
    document.addEventListener('keydown', keydown);
    return () => document.removeEventListener('keydown', keydown);
  }, [open, close]);
  function select(href: Href, replace = false) {
    if (navigating || !queue.current.enqueue(() => {
      setNavigating(false);
      if (replace) router.replace(href);
      else router.navigate(href);
    })) return;
    setNavigating(true);
    setOpen(false);
  }
  function item(label: string, href: Href, badge = 0, replace = false) {
    return <Pressable key={label} accessibilityRole="button"
      accessibilityLabel={badge ? t('Solicitudes pendientes, {{v0}} pendientes de revisión', { v0: badge }) : t(label)}
      disabled={navigating} onPress={() => select(href, replace)} style={({ pressed }) => [styles.item, pressed && styles.pressed]}>
      <Text style={styles.itemText}>{t(label)}</Text>
      {badge ? <Text style={styles.badge}>{badge}</Text> : null}
    </Pressable>;
  }
  const initials = name.trim().split(/\s+/).slice(0, 2).map(word => word[0]?.toUpperCase()).join('') || '—';
  const crestPlaceholder = <Text style={styles.initials} accessible={false}>{initials}</Text>;
  const back = clubTabs.find(path => path === pathname) ?? '/home';
  return <>
    <Pressable ref={trigger} accessibilityRole="button" accessibilityLabel={t('Abrir menú del club')}
      accessibilityState={{ expanded: open, disabled: navigating }} disabled={navigating} onPress={() => setOpen(true)}
      style={({ pressed }) => [styles.trigger, pressed && styles.pressed]}>
      <ClubCrest path={crest} name={name} size={32} fallback={crestPlaceholder} />
    </Pressable>
    <Modal visible={open} transparent statusBarTranslucent navigationBarTranslucent
      animationType={Platform.OS === 'android' && navigating ? 'none' : 'fade'}
      onRequestClose={close} onDismiss={() => queue.current.dismissed()}>
      <View style={styles.overlay} accessibilityViewIsModal onAccessibilityEscape={close}>
        <Pressable accessible={false} importantForAccessibility="no" style={StyleSheet.absoluteFill} onPress={close} />
        <View role="dialog" accessibilityLabel={t('Menú del club')} style={[styles.panel, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12, paddingLeft: insets.left + 12 }]} testID="club-side-menu">
          <View style={styles.header}>
            <ClubCrest path={crest} name={name} size={36} fallback={crestPlaceholder} />
            <Text style={styles.name} accessibilityRole="header">{name}</Text>
            <IconButton icon="cancel" variant="plain" label={t('Cerrar menú del club')} onPress={close} />
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.list}>
            {admin ? item('Editar información del club', '/club-info') : null}
            {item('Capitanes', '/club-settings')}
            {admin ? item('Historial de convocatorias', '/call-up-history') : null}
            {item('Palmarés y récords', { pathname: '/club-history', params: { view: 'awards', back } })}
            {item('Estadísticas de jugadores', { pathname: '/club-history', params: { view: 'stats', tab: 'players', back } })}
            <View style={styles.separator} />
            {showPerformance ? item('Valoraciones y rendimiento', '/performance') : null}
            {admin ? <>
              {item('Solicitudes pendientes', '/join-requests', pending)}
              {item('Invitar jugadores', '/invitations')}
              {item('Convocatorias periódicas', '/recurring-call-ups')}
              {item('Histórico de incidencias', '/incident-history')}
            </> : null}
            {item('Cambiar de club', '/clubs', 0, true)}
          </ScrollView>
          <View style={styles.footer}><AppVersion compact /></View>
        </View>
      </View>
    </Modal>
  </>;
}
const styles = StyleSheet.create({
  trigger: { minWidth: 44, minHeight: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  initials: { color: colors.primary, fontWeight: '800', fontSize: 13, backgroundColor: colors.background, padding: 6, borderRadius: 8, overflow: 'hidden' },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.62)', flexDirection: 'row' },
  panel: { flex: 1, maxWidth: 340, marginRight: 24, paddingRight: 12, paddingVertical: 12, backgroundColor: colors.surface, borderRightWidth: 1, borderColor: colors.border },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 6, paddingBottom: 12, borderBottomWidth: 1, borderColor: colors.border },
  name: { flex: 1, minWidth: 0, color: colors.text, fontWeight: '800', fontSize: 20 },
  list: { paddingTop: 8, paddingBottom: 8 },
  footer: { borderTopWidth: 1, borderColor: colors.border, paddingHorizontal: 12 },
  item: { minHeight: 48, borderRadius: 8, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10 },
  itemText: { color: colors.text, fontSize: 14, fontWeight: '600', flex: 1 },
  badge: { color: colors.background, backgroundColor: colors.primary, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 10, overflow: 'hidden', fontWeight: '700' },
  separator: { borderTopWidth: 1, borderColor: colors.border, marginVertical: 6, marginHorizontal: 12 },
  pressed: { backgroundColor: '#243622' },
});

import { clubPickerHref } from '@/features/clubs/picker-navigation';
import { router, usePathname, type Href } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { AccessibilityInfo, Animated, Easing, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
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
import { NavigationIcon } from './navigation-icon';
import { AppVersion } from './app-version';
import { clubTabPaths } from './club-menu-swipe';

const panelMaxWidth = 340;
const panelGutter = 24;
export function ClubMenu({ clubId, name, crest, openMenuRef, menuVisibleRef }: { clubId: string; name: string; crest: string | null | undefined; openMenuRef?: RefObject<(() => void) | null> | undefined; menuVisibleRef?: RefObject<boolean> | undefined }) {
  useLanguage();
  const { currentMembership, activeClub } = useClub();
  const { incoming, refresh: refreshRequests } = useRequests();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [open, setOpen] = useState(false);
  const [visible, setVisible] = useState(false);
  const [progress] = useState(() => new Animated.Value(0));
  const reduceMotion = useRef(true);
  const closing = useRef(false);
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
    let listening = true;
    let settingChanged = false;
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', enabled => {
      settingChanged = true;
      reduceMotion.current = enabled;
    });
    AccessibilityInfo.isReduceMotionEnabled().then(enabled => {
      if (listening && !settingChanged) reduceMotion.current = enabled;
    }).catch(() => {});
    return () => {
      listening = false;
      sub.remove();
      progress.stopAnimation();
    };
  }, [progress]);
  useEffect(() => {
    // Android's Modal has no onDismiss. Wait until visible=false has committed.
    if (Platform.OS !== 'android' || visible) return;
    const frame = requestAnimationFrame(() => queue.current.dismissed());
    return () => cancelAnimationFrame(frame);
  }, [visible]);
  const move = useCallback((toValue: 0 | 1, complete?: () => void) => {
    if (reduceMotion.current) {
      progress.setValue(toValue);
      complete?.();
      return;
    }
    Animated.timing(progress, {
      toValue,
      duration: toValue === 1 ? 260 : 210,
      easing: toValue === 1 ? Easing.out(Easing.cubic) : Easing.inOut(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
      isInteraction: false,
    }).start(({ finished }) => {
      if (finished) complete?.();
    });
  }, [progress]);
  const openMenu = useCallback(() => {
    if (visible || navigating) return;
    if (menuVisibleRef) menuVisibleRef.current = true;
    if (admin) refreshRequests();
    closing.current = false;
    progress.setValue(reduceMotion.current ? 1 : 0);
    setOpen(true);
    setVisible(true);
  }, [admin, navigating, progress, refreshRequests, visible, menuVisibleRef]);
  useEffect(() => {
    if (!menuVisibleRef) return;
    menuVisibleRef.current = visible;
    return () => { menuVisibleRef.current = false; };
  }, [menuVisibleRef, visible]);
  useEffect(() => {
    if (!openMenuRef) return;
    openMenuRef.current = openMenu;
    return () => { if (openMenuRef.current === openMenu) openMenuRef.current = null; };
  }, [openMenu, openMenuRef]);
  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    setOpen(false);
    move(0, () => setVisible(false));
  }, [move]);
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
    if (closing.current || navigating || !queue.current.enqueue(() => {
      setNavigating(false);
      if (replace) router.replace(href);
      else router.navigate(href);
    })) return;
    setNavigating(true);
    close();
  }
  function item(label: string, href: Href, badge = 0, replace = false) {
    return <Pressable key={label} accessibilityRole="button"
      accessibilityLabel={badge ? t('Solicitudes pendientes, {{v0}} pendientes de revisión', { v0: badge }) : t(label)}
      disabled={!open || navigating} onPress={() => select(href, replace)} style={({ pressed }) => [styles.item, pressed && styles.pressed]}>
      <Text style={styles.itemText}>{t(label)}</Text>
      {badge ? <Text style={styles.badge}>{badge}</Text> : null}
    </Pressable>;
  }
  const initials = name.trim().split(/\s+/).slice(0, 2).map(word => word[0]?.toUpperCase()).join('') || '—';
  const crestPlaceholder = <Text style={styles.initials} accessible={false}>{initials}</Text>;
  const back = clubTabPaths.find(path => path === pathname) ?? '/home';
  const panelWidth = Math.max(0, Math.min(panelMaxWidth, width - panelGutter));
  const translateX = useMemo(() => progress.interpolate({
    inputRange: [0, 1], outputRange: [-panelWidth, 0],
  }), [panelWidth, progress]);
  const triggerDisabled = navigating || (visible && !open);
  return <>
    <Pressable ref={trigger} accessibilityRole="button" accessibilityLabel={t('Abrir menú del club')}
      aria-expanded={open} accessibilityState={{ expanded: open, disabled: triggerDisabled }} disabled={triggerDisabled} onPress={openMenu}
      style={({ pressed }) => [styles.trigger, pressed && styles.pressed]}>
      <View pointerEvents="none" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.triggerContent}>
        <ClubCrest path={crest} name={name} size={32} fallback={crestPlaceholder} />
        <NavigationIcon name="menu" color={colors.primary} size={17} />
      </View>
    </Pressable>
    <Modal visible={visible} transparent statusBarTranslucent navigationBarTranslucent
      animationType="none" onShow={() => { if (!closing.current) move(1); }}
      onRequestClose={close} onDismiss={() => {
        if (Platform.OS === 'web' && !navigating) trigger.current?.focus();
        queue.current.dismissed();
      }}>
      <View style={styles.overlay} accessibilityViewIsModal onAccessibilityEscape={close}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.scrim, { opacity: progress }]} />
        <Pressable accessible={false} importantForAccessibility="no" style={StyleSheet.absoluteFill} onPress={close} />
        <Animated.View role="dialog" accessibilityLabel={t('Menú del club')} style={[styles.panel, { transform: [{ translateX }], paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12, paddingLeft: insets.left + 12 }]} testID="club-side-menu">
          <View style={styles.header}>
            <ClubCrest path={crest} name={name} size={36} fallback={crestPlaceholder} />
            <Text style={styles.name} accessibilityRole="header">{name}</Text>
            <IconButton icon="cancel" variant="plain" label={t('Cerrar menú del club')} onPress={close} />
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.list}>
            {admin ? item('Editar información del club', '/club-info') : null}
            {item('Capitanes', '/club-settings')}
            {admin ? item('Historial de convocatorias', '/call-up-history') : null}
            {item('Palmarés', { pathname: '/club-history', params: { view: 'awards', back } })}
            {item('Estadísticas de equipo', { pathname: '/club-history', params: { view: 'stats', tab: 'matches', back } })}
            <View style={styles.separator} />
            {showPerformance ? item('Valoraciones y rendimiento', '/performance') : null}
            {admin ? <>
              {item('Solicitudes pendientes', '/join-requests', pending)}
              {item('Invitar jugadores', '/invitations')}
              {item('Convocatorias periódicas', '/recurring-call-ups')}
              {item('Configuración de la IA', '/chronicle-settings')}
              {item('Histórico de incidencias', '/incident-history')}
            </> : null}
            {item('Cambiar de club', clubPickerHref('/clubs'), 0, true)}
          </ScrollView>
          <View style={styles.footer}><AppVersion compact /></View>
        </Animated.View>
      </View>
    </Modal>
  </>;
}
const styles = StyleSheet.create({
  trigger: { minWidth: 44, minHeight: 44, borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
  triggerContent: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  initials: { color: colors.primary, fontWeight: '800', fontSize: 13, backgroundColor: colors.background, padding: 6, borderRadius: 8, overflow: 'hidden' },
  overlay: { flex: 1, flexDirection: 'row', overflow: 'hidden' },
  scrim: { backgroundColor: 'rgba(0,0,0,0.62)' },
  panel: { flex: 1, maxWidth: panelMaxWidth, marginRight: panelGutter, paddingRight: 12, paddingVertical: 12, backgroundColor: colors.surface, borderRightWidth: 1, borderColor: colors.border },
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

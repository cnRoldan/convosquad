import { t, useLanguage } from '@/features/i18n/runtime';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PropsWithChildren, ReactNode } from 'react';
import { ActivityIndicator, Keyboard, KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { TextInputProps } from 'react-native';
import { router, useSegments } from 'expo-router';
import { useIsFocused, useRoute } from 'expo-router/react-navigation';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors } from '@/theme';
import { useClub } from '@/features/clubs/club-context';
import { clubSwipeTarget, clubTabPaths, type ClubSwipeDirection } from './club-menu-swipe';
import { ClubSwipeExclusion, useClubSwipeExclusion } from './club-swipe-exclusion';
import { SessionIdentity } from './session-identity';
import { clubTabFrame } from './club-tab-frame';
import { useClubMenuSwipe } from './use-club-menu-swipe';
import { useWebPullToRefresh } from './use-web-pull-to-refresh';

// These club detail routes already have a navigation header and a way back.
const clubDetailRoutes = new Set([
  'club-info', 'club-settings', 'call-up-history', 'club-history', 'performance',
  'join-requests', 'invitations', 'recurring-call-ups', 'incident-history', 'lineup',
]);

export function Screen({ children, compact = false, wide = false, footer, onRefresh, refreshing = false, scrollEnabled = true, headerShown, fill = false, webPullToRefresh = false, clubTabSwipe = true, keyboardFixed = false, keyboardFixedHeader }: PropsWithChildren<{ compact?: boolean; wide?: boolean; footer?: ReactNode; onRefresh?: (() => void) | undefined; refreshing?: boolean; scrollEnabled?: boolean; headerShown?: boolean; fill?: boolean; webPullToRefresh?: boolean; clubTabSwipe?: boolean; keyboardFixed?: boolean; keyboardFixedHeader?: ReactNode }>) {
  useLanguage();
  const segments = useSegments();
  const isClubDetail = clubDetailRoutes.has(segments.at(-1) ?? '');
  const hasHeader = headerShown ?? (isClubDetail || segments.some(segment => segment === '(account)' || segment === '(manage)'));
  const view = useRef<View>(null);
  const scroll = useRef<ScrollView>(null);
  const openClubMenu = useRef<(() => void) | null>(null);
  const menuVisible = useRef(false);
  const route = useRoute();
  const focused = useIsFocused();
  const { activeClub } = useClub();
  const tab = clubTabPaths.find(path => path === `/${route.name}`);
  const mainTabFrame = !hasHeader && segments[0] === '(club)' && Boolean(tab);
  const primaryClubTab = clubTabSwipe && mainTabFrame && segments.at(-1) === route.name;
  const allowSwipe = primaryClubTab && focused && Boolean(activeClub);
  const canSwipe = useCallback((direction: ClubSwipeDirection) => {
    if (!tab || menuVisible.current) return false;
    const target = clubSwipeTarget(tab, direction);
    return target === 'menu' ? Boolean(openClubMenu.current) : Boolean(target);
  }, [tab]);
  const onSwipe = useCallback((direction: ClubSwipeDirection) => {
    if (!tab || !canSwipe(direction)) return;
    const target = clubSwipeTarget(tab, direction);
    if (target === 'menu') openClubMenu.current?.();
    else if (target) router.navigate(target);
  }, [tab, canSwipe]);
  const { handlers: swipeHandlers, cancel: cancelSwipe } = useClubMenuSwipe(view, scroll, allowSwipe, canSwipe, onSwipe);
  const [footerHeight, setFooterHeight] = useState(0);
  useWebPullToRefresh(scroll, webPullToRefresh && scrollEnabled ? onRefresh : undefined, refreshing);
  // A chat composer cannot sit in a scrolling content container: on iOS
  // keyboard insets permit scrolling, but do not guarantee that its bottom is
  // visible. Opt this screen into a bounded layout, with its own message scroll.
  const [keyboardVisible,setKeyboardVisible]=useState(false);
  useEffect(()=>{
    if(!keyboardFixed||Platform.OS==='web'){setKeyboardVisible(false);return;}
    setKeyboardVisible(Keyboard.isVisible());
    const show=Keyboard.addListener(Platform.OS==='ios'?'keyboardWillShow':'keyboardDidShow',()=>setKeyboardVisible(true));
    const hide=Keyboard.addListener(Platform.OS==='ios'?'keyboardWillHide':'keyboardDidHide',()=>setKeyboardVisible(false));
    return ()=>{show.remove();hide.remove();};
  },[keyboardFixed]);
  const editing=keyboardFixed&&keyboardVisible;
  const contentStyle=[styles.content, fill && { flexGrow: 1 }, compact && styles.compactContent, wide && { maxWidth: 1200 }, mainTabFrame && clubTabFrame, footer ? { paddingBottom: footerHeight + 24 } : undefined];
  const frame=(
      <SafeAreaView ref={view} {...swipeHandlers} style={styles.safe} edges={hasHeader ? ['left', 'right'] : ['top', 'left', 'right']}>
        {primaryClubTab&&!editing ? <SessionIdentity openMenuRef={tab === '/home' ? openClubMenu : undefined} menuVisibleRef={tab ? menuVisible : undefined} /> : null}
        {keyboardFixed ?
          <View testID={mainTabFrame ? "club-tab-scroll" : undefined} style={styles.fixedViewport}>
            <View style={[contentStyle, styles.fixedContent]}>
              {!editing?keyboardFixedHeader:null}
              {children}
            </View>
          </View>
          : <ScrollView testID={mainTabFrame ? "club-tab-scroll" : undefined} ref={scroll} scrollEnabled={scrollEnabled} alwaysBounceVertical={onRefresh ? true : undefined} refreshControl={onRefresh && Platform.OS !== 'web' ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} colors={[colors.primary]} /> : undefined} style={{ flex: 1 }} contentContainerStyle={contentStyle} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" automaticallyAdjustContentInsets={false} contentInsetAdjustmentBehavior="never" automaticallyAdjustKeyboardInsets>
          {Platform.OS === 'web' && webPullToRefresh && refreshing ? <ActivityIndicator color={colors.primary} /> : null}
          {children}
        </ScrollView>}
        {footer ? <View pointerEvents="box-none" style={{ position: 'absolute', bottom: 0, left: 0, right: 0 }} onLayout={event => setFooterHeight(Math.ceil(event.nativeEvent.layout.height))}>{footer}</View> : null}
      </SafeAreaView>
  );
  return (
    <ClubSwipeExclusion.Provider value={allowSwipe ? cancelSwipe : null}>
      {keyboardFixed&&Platform.OS==='ios'
        ? <KeyboardAvoidingView style={styles.safe} behavior="padding">{frame}</KeyboardAvoidingView>
        : frame}
    </ClubSwipeExclusion.Provider>
  );
}

export function Heading({ title, subtitle, leading, action, titleSize }: { title: string; subtitle?: string; leading?: ReactNode; action?: ReactNode; titleSize?: number | undefined }) {
  useLanguage();
  const sizing = titleSize === undefined ? undefined : { fontSize: titleSize };
  return (
    <View style={styles.heading}>
      <Text style={styles.eyebrow}>{t("CONVOSQUAD · CLUBES PRO")}</Text>
      {leading || action ? <View style={styles.titleRow}>
        {leading}
        <Text accessibilityRole="header" style={[styles.title, styles.titleWithAction, sizing]}>{title}</Text>
        {action}
      </View> : <Text accessibilityRole="header" style={[styles.title, sizing]}>{title}</Text>}
      {subtitle ? <Text style={styles.body}>{subtitle}</Text> : null}
    </View>
  );
}

export function Body({ children, numberOfLines }: PropsWithChildren<{ numberOfLines?: number | undefined }>) {
  useLanguage();
  return <Text style={styles.body} numberOfLines={numberOfLines}>{children}</Text>;
}

export function Card({ title, subtitle, action, children }: PropsWithChildren<{ title?: string; subtitle?: string | undefined; action?: ReactNode }>) {
  useLanguage();
  const header = title ? subtitle ? (
    <View style={[styles.cardHeading, action ? styles.cardHeadingWithAction : null]}>
      <Text style={styles.cardTitle}>{title}</Text>
      <Text style={styles.cardSubtitle}>{subtitle}</Text>
    </View>
  ) : <Text style={[styles.cardTitle, action ? styles.cardHeadingWithAction : null]}>{title}</Text> : null;
  return (
    <View style={styles.card}>
      {action ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>{header}{action}</View> : header}
      {children}
    </View>
  );
}

export function Button({ label, onPress, secondary = false, disabled = false, badge, floatingBadge = false, accessibilityLabel, expanded }: {
  label: string;
  onPress: () => void;
  secondary?: boolean;
  disabled?: boolean;
  badge?: number;
  floatingBadge?: boolean;
  accessibilityLabel?: string;
  expanded?: boolean | undefined;
}) {
  useLanguage();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled, expanded }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        secondary && styles.secondaryButton,
        floatingBadge && styles.buttonBadgeAnchor,
        (pressed || disabled) && styles.dimmed,
      ]}
    >
      {badge && badge > 0 ? <View style={{ width: '100%', flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={[styles.buttonText, secondary && styles.secondaryButtonText, { flex: 1 }]}>{t(label)}</Text>
        {!floatingBadge ? <View style={{ minWidth: 24, minHeight: 24, paddingHorizontal: 7, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary }}>
          <Text style={{ color: colors.background, fontSize: 12, fontWeight: '800' }}>{badge}</Text>
        </View> : null}
      </View> : <Text style={[styles.buttonText, secondary && styles.secondaryButtonText]}>{t(label)}</Text>}
      {floatingBadge && badge && badge > 0 ? <View pointerEvents="none" style={styles.floatingBadge}><Text style={styles.floatingBadgeText}>{badge}</Text></View> : null}
    </Pressable>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  useLanguage();
  const cancelSwipe = useClubSwipeExclusion();
  return (
    <View style={styles.field} onTouchStart={cancelSwipe ?? undefined}>
      <Text style={styles.fieldLabel}>{t(label)}</Text>
      <TextInput
        {...props}
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        selectionColor={colors.primary}
        style={[styles.input, props.style]}
      />
    </View>
  );
}

export const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  fixedViewport: { flex: 1, minHeight: 0 },
  fixedContent: { flex: 1, minHeight: 0, paddingVertical: 12, paddingBottom: 12, gap: 12 },
  content: { paddingHorizontal: 24, paddingVertical: 24, gap: 20, width: '100%', maxWidth: 600, alignSelf: 'center', paddingBottom: 40 },
  compactContent: { paddingHorizontal: 16, paddingVertical: 16, gap: 12, maxWidth: 880 },
  heading: { gap: 12, marginVertical: 12 },
  eyebrow: { color: colors.primary, fontSize: 12, fontWeight: '700', letterSpacing: 2 },
  title: { color: colors.text, fontSize: 32, fontWeight: '800' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  titleWithAction: { flexShrink: 1, minWidth: 0 },
  body: { color: colors.muted, fontSize: 16, lineHeight: 24 },
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 20, padding: 20, gap: 12 },
  cardHeading: { gap: 4 },
  cardHeadingWithAction: { flex: 1, minWidth: 0 },
  cardTitle: { color: colors.text, fontSize: 20, fontWeight: '700' },
  cardSubtitle: { color: colors.muted, fontSize: 13 },
  button: { backgroundColor: colors.primary, minHeight: 52, justifyContent: 'center', alignItems: 'center', borderRadius: 14, padding: 14 },
  buttonText: { color: colors.background, fontSize: 16, fontWeight: '700', textAlign: 'center' },
  secondaryButton: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  secondaryButtonText: { color: colors.text },
  buttonBadgeAnchor: { position: 'relative' },
  floatingBadge: { position: 'absolute', top: -9, right: 2, minWidth: 28, height: 28, paddingHorizontal: 7, borderRadius: 14, borderWidth: 2, borderColor: colors.background, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  floatingBadgeText: { color: colors.background, fontSize: 12, fontWeight: '800' },
  dimmed: { opacity: 0.6 },
  field: { gap: 8 },
  fieldLabel: { color: colors.text, fontWeight: '600', fontSize: 14 },
  input: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 14, padding: 16, color: colors.text, fontSize: 16, minHeight: 52 },
});

export function Options<T extends string>({ options, value, onChange, disabled = false, asTabs = false, fitTabs = false }: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  asTabs?: boolean;
  fitTabs?: boolean;
}) {
  useLanguage();
  return <View accessibilityRole={asTabs ? 'tablist' : undefined} style={{ flexDirection: 'row', flexWrap: fitTabs ? 'nowrap' : 'wrap', gap: 8 }}>
    {options.map((option) => <Pressable key={option.value} accessibilityRole={asTabs ? 'tab' : 'button'} aria-selected={asTabs ? value === option.value : undefined}
      disabled={disabled} accessibilityState={{ selected: value === option.value, disabled }} onPress={() => onChange(option.value)}
      style={{ minHeight: 44, padding: 12, ...(fitTabs ? { flex: 1, minWidth: 0, maxWidth: 160, paddingHorizontal: 6, justifyContent: 'center' } : {}), borderRadius: 12, borderWidth: 1, borderColor: value === option.value ? colors.primary : colors.border, backgroundColor: colors.surface }}>
      <Text style={{ color: value === option.value ? colors.primary : colors.text, fontWeight: '600', ...(fitTabs ? { textAlign: 'center' } : {}) }}>{t(option.label)}</Text>
    </Pressable>)}
  </View>;
}

export function Message({ children, error = false }: PropsWithChildren<{ error?: boolean }>) {
  useLanguage();
  return <Text accessibilityLiveRegion="polite" style={[styles.body, { color: error ? colors.danger : colors.primary }]}>{typeof children === 'string' ? t(children) : children}</Text>;
}

export function DemoNotice() {
  useLanguage();
  return <Body>{t("Modo demo. Explora un club de ejemplo. Crea una cuenta para organizar tu equipo.")}</Body>;
}

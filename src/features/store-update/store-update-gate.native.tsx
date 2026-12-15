import { useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { AppState, BackHandler, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { applicationId, nativeApplicationVersion } from 'expo-application';
import { t, useLanguage } from '@/features/i18n/runtime';
import { colors } from '@/theme';
import { fetchStoreUpdate, type StoreUpdate } from './policy';

const CHECK_TIMEOUT_MS = 5_000;
const BLOCKED_RECHECK_MS = 60_000;

export function StoreUpdateGate({ children }: PropsWithChildren) {
  useLanguage();
  const [update, setUpdate] = useState<StoreUpdate | null>(null);
  const [dismissed, setDismissed] = useState('');
  const [linkError, setLinkError] = useState('');
  const activeRule = useRef<StoreUpdate | null>(null);
  useEffect(() => {
    const platform = Platform.OS;
    if (__DEV__ || applicationId !== 'com.convosquad.app' || !nativeApplicationVersion ||
        (platform !== 'ios' && platform !== 'android')) return;
    let pending: AbortController | null = null;
    let timeout: ReturnType<typeof setTimeout> | null = null;

    function cancel() {
      pending?.abort();
      pending = null;
      if (timeout !== null) clearTimeout(timeout);
    }
    function apply(rule: StoreUpdate | null) {
      activeRule.current = rule;
      setUpdate(rule);
    }
    function refresh() {
      if (platform !== 'ios' && platform !== 'android') return;
      cancel();
      const controller = new AbortController();
      pending = controller;
      timeout = setTimeout(() => {
        if (pending !== controller) return;
        cancel();
        apply(null);
      }, CHECK_TIMEOUT_MS);
      void fetchStoreUpdate(platform, nativeApplicationVersion, Platform.Version, controller.signal).then(rule => {
        if (pending !== controller) return;
        cancel();
        apply(rule);
      });
    }
    if (AppState.currentState === 'active' || AppState.currentState === null) refresh();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') refresh();
      else cancel();
    });
    // Re-check while blocking so an operator can remove a mistaken requirement
    // without asking users to restart, but don't interrupt normal use by polling.
    const recheck = setInterval(() => {
      if (activeRule.current?.mode === 'required' && AppState.currentState === 'active') refresh();
    }, BLOCKED_RECHECK_MS);
    return () => {
      subscription.remove();
      clearInterval(recheck);
      cancel();
    };
  }, []);

  const prompted = update !== null && (update.mode === 'required' || update.latest !== dismissed);
  useEffect(() => {
    if (!prompted || !update) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (update.mode === 'optional') setDismissed(update.latest);
      return true;
    });
    return () => subscription.remove();
  }, [prompted, update]);

  async function openStore(rule: StoreUpdate) {
    setLinkError('');
    try {
      await Linking.openURL(rule.url);
    } catch {
      setLinkError(rule.latest);
    }
  }

  return <View style={styles.root}>
    <View style={styles.root} pointerEvents={prompted ? 'none' : 'auto'}
      accessibilityElementsHidden={prompted} importantForAccessibility={prompted ? 'no-hide-descendants' : 'auto'}>
      {children}
    </View>
    {prompted && update ? <ScrollView style={styles.overlay} contentContainerStyle={styles.center}
      accessibilityViewIsModal testID="store-update-prompt">
      <Text accessibilityRole="header" style={styles.title}>
        {t(update.mode === 'required' ? 'Actualización necesaria' : 'Actualización disponible')}
      </Text>
      <Text style={styles.copy}>{t(update.mode === 'required'
        ? 'Actualiza ConvoSquad para seguir usando la app.'
        : 'Hay una nueva versión de ConvoSquad en tu tienda.')}</Text>
      {linkError === update.latest ? <Text style={styles.copy} accessibilityRole="alert">
        {t('No se pudo abrir la tienda. Inténtalo de nuevo.')}
      </Text> : null}
      <Pressable style={styles.primary} accessibilityRole="button" onPress={() => void openStore(update)}>
        <Text style={styles.primaryText}>{t('Actualizar ahora')}</Text>
      </Pressable>
      {update.mode === 'optional' ? <Pressable style={styles.secondary} accessibilityRole="button"
        onPress={() => setDismissed(update.latest)}>
        <Text style={styles.copy}>{t('Más tarde')}</Text>
      </Pressable> : null}
    </ScrollView> : null}
  </View>;
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  overlay: { ...StyleSheet.absoluteFill, backgroundColor: colors.background, zIndex: 100 },
  center: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 18, padding: 32, paddingVertical: 56 },
  title: { color: colors.primary, fontWeight: '900', fontSize: 28, textAlign: 'center' },
  copy: { color: colors.text, fontSize: 16, textAlign: 'center' },
  primary: { minHeight: 48, paddingVertical: 12, paddingHorizontal: 24, borderRadius: 12, justifyContent: 'center', backgroundColor: colors.primary },
  primaryText: { color: colors.background, textAlign: 'center', fontWeight: '800', fontSize: 16 },
  secondary: { minHeight: 48, paddingHorizontal: 24, justifyContent: 'center' },
});

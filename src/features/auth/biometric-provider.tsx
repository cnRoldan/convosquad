import { createContext, useContext, useEffect, useState, useSyncExternalStore, type PropsWithChildren } from 'react';
import { ActivityIndicator, AppState, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import { useAuth } from './auth-context';
import { BiometricLock, biometricPresentation } from './biometric-lock';
import { colors } from '@/theme';
import { t, useLanguage } from '@/features/i18n/runtime';
import { LanguageSelector } from '@/features/i18n/language-selector';

const Context = createContext<{ lock: BiometricLock; state: ReturnType<BiometricLock['snapshot']> } | null>(null);
export function BiometricProvider({ children }: PropsWithChildren) {
  useLanguage();
  const auth = useAuth();
  const userId = !auth.isDemo && !auth.isRecovery ? auth.session?.user.id ?? null : null;
  const [lock] = useState(() => new BiometricLock({
    read: async id => Platform.OS !== 'web' && await SecureStore.getItemAsync(`biometric.${id}`) === '1',
    write: (id, enabled) => SecureStore.setItemAsync(`biometric.${id}`, enabled ? '1' : '0', { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }),
    authenticate: async () => (await LocalAuthentication.authenticateAsync({ promptMessage: t('Desbloquear ConvoSquad'), cancelLabel: t('Cancelar'), fallbackLabel: t('Usar código'), disableDeviceFallback: false, biometricsSecurityLevel: 'strong' })).success,
    now: Date.now,
  }));
  const state = useSyncExternalStore(lock.subscribe, lock.snapshot, lock.snapshot);
  const [logoutError, setLogoutError] = useState('');
  const [coverPresented, setCoverPresented] = useState(false);
  useEffect(() => { void lock.setUser(userId); }, [lock, userId]);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    lock.appState(AppState.currentState);
    const subscription = AppState.addEventListener('change', next => lock.appState(next));
    return () => subscription.remove();
  }, [lock]);
  useEffect(() => {
    if (Platform.OS === 'web' || !coverPresented || !state.ready || !state.locked || state.hidden || state.busy || state.userId !== userId) return;
    const frame = requestAnimationFrame(() => void lock.unlockAutomatically());
    return () => cancelAnimationFrame(frame);
  }, [lock, coverPresented, state.ready, state.locked, state.hidden, state.busy, state.userId, userId]);
  const { ready, blocked, nativeCover, inlineCover } = biometricPresentation(state, userId, auth.isLoading, coverPresented, Platform.OS === 'ios');
  useEffect(() => {
    if (blocked) return;
    const frame = requestAnimationFrame(() => setCoverPresented(false));
    return () => cancelAnimationFrame(frame);
  }, [blocked]);
  async function password() {
    setLogoutError('');
    try {
      const id = state.userId;
      await auth.signOut();
      if (id) await SecureStore.deleteItemAsync(`biometric.${id}`);
    }
    catch { setLogoutError('No se pudo cerrar la sesión. Comprueba tu conexión e inténtalo de nuevo.'); }
  }
  const context = { lock, state };
  if (Platform.OS === 'web') return <Context.Provider value={context}>{children}</Context.Provider>;
  return <Context.Provider value={context}>
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1, opacity: blocked ? 0 : 1 }} pointerEvents={blocked ? 'none' : 'auto'} accessibilityElementsHidden={blocked} importantForAccessibility={blocked ? 'no-hide-descendants' : 'auto'}>{children}</View>
      {inlineCover ? <View style={styles.transitionCover} accessibilityViewIsModal>
        <ActivityIndicator color={colors.primary} accessibilityLabel={t('Comprobando tu sesión…')} />
      </View> : null}
      <Modal visible={nativeCover} animationType="none" onShow={() => setCoverPresented(true)} onDismiss={() => setCoverPresented(false)} onRequestClose={() => undefined}>
        <ScrollView accessibilityViewIsModal style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={styles.cover}>
          <Text style={styles.title}>ConvoSquad</Text>
          <LanguageSelector inline />
          {!ready || state.busy || state.hidden ? <ActivityIndicator color={colors.primary} /> : <>
            <Text style={styles.copy}>{t('Desbloquea tu sesión para continuar.')}</Text>
            {state.error ? <Text accessibilityRole="alert" style={styles.error}>{t(state.error)}</Text> : null}
            <Pressable style={styles.button} accessibilityRole="button" onPress={() => void lock.unlock()}><Text style={styles.buttonText}>{t('Desbloquear')}</Text></Pressable>
            <Pressable style={styles.secondary} accessibilityRole="button" disabled={auth.isSigningOut} onPress={() => void password()}><Text style={styles.copy}>{t(auth.isSigningOut ? 'Cerrando sesión…' : 'Volver a entrar con contraseña')}</Text></Pressable>
            {logoutError ? <Text style={styles.error}>{t(logoutError)}</Text> : null}
          </>}
        </ScrollView>
      </Modal>
    </View>
  </Context.Provider>;
}
export function useBiometrics() {
  const value = useContext(Context);
  if (!value) throw new Error('BiometricProvider is required');
  return value;
}
const styles = StyleSheet.create({
  transitionCover: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: colors.background, justifyContent: 'center', alignItems: 'center' },
  cover: { flexGrow: 1, backgroundColor: colors.background, justifyContent: 'center', alignItems: 'center', padding: 32, gap: 22 },
  title: { fontSize: 30, color: colors.primary, fontWeight: '900' },
  copy: { color: colors.text, textAlign: 'center', fontSize: 16 },
  error: { color: colors.danger, textAlign: 'center' },
  button: { minHeight: 48, paddingHorizontal: 24, justifyContent: 'center', backgroundColor: colors.primary, borderRadius: 12 },
  buttonText: { color: colors.background, fontWeight: '800' },
  secondary: { minHeight: 48, justifyContent: 'center' },
});

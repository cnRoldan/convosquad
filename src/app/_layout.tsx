import { clubDetailBackOptions } from '@/components/header-back-options';
import { t, useLanguage } from '@/features/i18n/runtime';
import { NavigationLeaveGuardProvider } from '@/components/navigation-leave-guard';
import { GuardedStack as Stack, useGuardedStackRouter } from '@/components/guarded-stack';
import { BiometricProvider } from '@/features/auth/biometric-provider';
import { LanguageProvider } from '@/features/i18n/language-provider';
import { DarkTheme, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { ClubProvider } from '@/features/clubs/club-context';
import { AuthProvider } from '@/features/auth/auth-context';
import { PendingInviteProvider } from '@/features/invitations/pending-invite-context';
import { PendingPushProvider } from '@/features/notifications/pending-push-context';
import { NativePushLifecycle } from '@/features/notifications/native-lifecycle';
import { RequestsProvider } from '@/features/join-requests/requests-context';
import { colors } from '@/theme';
import { StoreUpdateGate } from '@/features/store-update/store-update-gate';

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: colors.background, card: colors.surface, text: colors.text, primary: colors.primary, border: colors.border },
};

export default function RootLayout() {
  return <NavigationLeaveGuardProvider><RootNavigation /></NavigationLeaveGuardProvider>;
}
function RootNavigation() {
  useLanguage();
  const leaveGuardRouter = useGuardedStackRouter();
  return (
    <ThemeProvider value={theme}>
      <AuthProvider>
      <LanguageProvider>
      <BiometricProvider>
        <StoreUpdateGate>
        <PendingPushProvider>
        <PendingInviteProvider>
          <ClubProvider>
          <RequestsProvider>
            <NativePushLifecycle />
            <StatusBar style="light" />
            <Stack UNSTABLE_router={leaveGuardRouter} screenOptions={{ headerShown: false }}>
              <Stack.Screen name="index" />
              <Stack.Screen name="(auth)" />
              <Stack.Screen name="clubs" />
              <Stack.Screen name="delete-account" />
              <Stack.Screen name="privacy" />
              <Stack.Screen name="(account)" />
              <Stack.Screen name="(manage)" />
              <Stack.Screen name="club-settings" options={{ title: t("Capitanes"), headerShown: true, headerShadowVisible: false,
                ...clubDetailBackOptions() }} />
              <Stack.Screen name="notification" />
              <Stack.Screen name="invite" />
              <Stack.Screen name="(club)" options={{ gestureEnabled: false }} />
              <Stack.Screen name="auth/callback" />
              <Stack.Screen name="+not-found" />
            </Stack>
          </RequestsProvider>
          </ClubProvider>
        </PendingInviteProvider>
        </PendingPushProvider>
        </StoreUpdateGate>
      </BiometricProvider>
      </LanguageProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

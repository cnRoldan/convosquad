import { clubPickerHref } from '@/features/clubs/picker-navigation';
import { t, useLanguage } from '@/features/i18n/runtime';
import { clubDetailBackOptions, headerBackOptions } from '@/components/header-back-options';
import { router, Stack } from 'expo-router';
import { AuthAccess } from '@/components/access';

export default function AccountLayout() {
  useLanguage();
  return <AuthAccess><Stack screenOptions={({ route }) => ({
    ...headerBackOptions(() => {
      if (router.canGoBack()) router.back();
      else router.replace(clubPickerHref('/clubs', (route.params as { picker?: string } | undefined)?.picker === '1'));
    }, t('Volver')),
    headerBackButtonDisplayMode: 'minimal', headerShadowVisible: false,
  })}>
    <Stack.Screen name="performance" options={{ title: t("Valoraciones y rendimiento"), ...clubDetailBackOptions() }} />
    <Stack.Screen name="change-ea-id" options={{ title: t("Cambiar mi ID de EA") }} />
    <Stack.Screen name="change-password" options={{ title: t("Cambiar mi contraseña") }} />
    <Stack.Screen name="biometrics" options={{ title: 'Acceso biométrico' }} />
    <Stack.Screen name="notifications" options={{ title: t("Notificaciones") }} />
    <Stack.Screen name="create-club" options={{ title: t("Crear club") }} />
    <Stack.Screen name="search-clubs" options={{ title: t("Buscar clubes") }} />
    <Stack.Screen name="complete-player" options={{ title: 'Tu ficha de jugador' }} />
    <Stack.Screen name="my-requests" options={{ title: t("Mis solicitudes") }} />
  </Stack></AuthAccess>;
}

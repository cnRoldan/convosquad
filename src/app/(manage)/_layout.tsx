import { t, useLanguage } from '@/features/i18n/runtime';
import { clubDetailBackOptions } from '@/components/header-back-options';
import { Stack } from 'expo-router';
import { ClubAccess } from '@/components/access';

export default function ManageLayout() {
  useLanguage();
  return <ClubAccess admin><Stack screenOptions={{ ...clubDetailBackOptions(), headerBackButtonDisplayMode: 'minimal', headerShadowVisible: false }}>
    <Stack.Screen name="chronicle-settings" options={{ title: t('Configuración de la IA') }} />
    <Stack.Screen name="club-info" options={{ title: t("Editar información") }} />
    <Stack.Screen name="lineup-history" options={{ title: t("Alineación histórica") }} />
    <Stack.Screen name="call-up-history" options={{ title: t("Historial de convocatorias") }} />
    <Stack.Screen name="historical-call-up" options={{ title: t('Convocatoria histórica') }} />
    <Stack.Screen name="call-up-ratings" options={{ title: t("Valorar jugadores") }} />
    <Stack.Screen name="incident-history" options={{ title: t('Histórico de incidencias') }} />
    <Stack.Screen name="call-up-player-totals" options={{ title: t("Total por jugador") }} />
    <Stack.Screen name="trial-history" options={{ title: t("Historial de pruebas") }} />
    <Stack.Screen name="recurring-call-ups" options={{ title: t("Convocatorias periódicas") }} />
    <Stack.Screen name="create-call-up" options={{ title: t("Crear convocatoria") }} />
    <Stack.Screen name="trials/[id]" options={{ title: t("Pruebas") }} />
    <Stack.Screen name="inactive-players" options={{ title: t("Jugadores inactivos") }} />
    <Stack.Screen name="players/new" options={{ title: t("Añadir jugador") }} />
    <Stack.Screen name="players/[id]" options={{ title: t("Editar jugador") }} />
    <Stack.Screen name="roster-import" options={{ title: t("Importar plantilla") }} />
    <Stack.Screen name="join-requests" options={{ title: t("Solicitudes pendientes") }} />
    <Stack.Screen name="invitations" options={{ title: t("Invitaciones") }} />
  </Stack></ClubAccess>;
}

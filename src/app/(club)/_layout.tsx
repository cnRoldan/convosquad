import { useLeaveGuardRouter } from '@/components/navigation-leave-guard';
import { t, useLanguage } from '@/features/i18n/runtime';
import { Tabs } from 'expo-router/js-tabs';
import { NavigationIcon } from '@/components/navigation-icon';
import { ClubAccess } from '@/components/access';
import { headerBackOptions } from '@/components/header-back-options';
import { router } from 'expo-router';
import { colors } from '@/theme';

export default function ClubLayout() {
  useLanguage();
  const leaveGuardRouter = useLeaveGuardRouter();
  return <ClubAccess>
    <Tabs UNSTABLE_router={leaveGuardRouter} screenOptions={{
      headerShown: false,
      tabBarActiveTintColor: colors.primary,
      tabBarInactiveTintColor: colors.muted,
      tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border },
    }}>
      <Tabs.Screen name="home" options={{ title: t("Inicio"), tabBarAccessibilityLabel: t("Inicio"), tabBarIcon: ({ color }) => <NavigationIcon name="house" color={color} /> }} />
      <Tabs.Screen name="roster" options={{ title: t("Plantilla"), tabBarAccessibilityLabel: t("Plantilla"), tabBarIcon: ({ color }) => <NavigationIcon name="shirt" color={color} /> }} />
      <Tabs.Screen name="call-up" options={{ title: t("Convocatoria"), tabBarAccessibilityLabel: t("Convocatoria"), tabBarIcon: ({ color }) => <NavigationIcon name="user-round-check" color={color} /> }} />
      <Tabs.Screen name="competitions" options={{ title: "VPG", tabBarAccessibilityLabel: "VPG", tabBarIcon: ({ color }) => <NavigationIcon name="trophy" color={color} /> }} />
      <Tabs.Screen name="analyst" options={{ tabBarHideOnKeyboard: true, title: t("Analista"), tabBarAccessibilityLabel: t("Analista"), tabBarIcon: ({ color }) => <NavigationIcon name="sparkles" color={color} /> }} />
      <Tabs.Screen name="club-history" options={({ route }) => {
        const params = route.params as { view?: string; back?: string } | undefined;
        const destination = (['/home','/roster','/call-up','/competitions','/analyst'] as const).find(path => path === params?.back) ?? '/competitions';
        // Expo only resolves the href shortcut on static tab options. Hide this dynamic route explicitly.
        return { tabBarButton: () => null, tabBarItemStyle: { display: 'none' }, title: t(params?.view === 'stats' ? 'Estadísticas' : params?.view === 'awards' ? 'Palmarés' : 'Histórico del club'), headerShown: true, headerShadowVisible: false,
          ...headerBackOptions(() => router.navigate(destination), t('Volver')) };
      }} />
      <Tabs.Screen name="lineup" options={{
        href: null,
        title: t('Convocatoria actual'),
        headerShown: true,
        headerShadowVisible: false,
        ...headerBackOptions(() => router.replace('/call-up'), t('Convocatoria actual')),
      }} />
      <Tabs.Screen name="premium" options={{ href: null }} />
    </Tabs>
  </ClubAccess>;
}

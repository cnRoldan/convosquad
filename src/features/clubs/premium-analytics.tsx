import { type PropsWithChildren, useCallback } from 'react';
import { router, useFocusEffect } from 'expo-router';
import { Body, Button, Card, Heading, Message, Screen } from '@/components/ui';
import { useAuth } from '@/features/auth/auth-context';
import { useClub } from '@/features/clubs/club-context';
import { t, useLanguage } from '@/features/i18n/runtime';
import { useResource } from '@/hooks/use-resource';
import { readClubPremium } from './service';

export function useClubAnalyticsAccess() {
  const { activeClub } = useClub();
  const { session, isDemo } = useAuth();
  const clubId = activeClub?.id;
  const enabled = Boolean(clubId && session && !isDemo);
  const load = useCallback(() => clubId ? readClubPremium(clubId) : Promise.resolve(null), [clubId]);
  const resource = useResource(`club-analytics-access:${session?.user.id}:${clubId}`, load, enabled);
  const { reload } = resource;
  useFocusEffect(useCallback(() => {
    if (!enabled) return;
    reload();
    const timer = setInterval(reload, 60000);
    return () => clearInterval(timer);
  }, [enabled, reload]));
  return resource;
}

export function ClubAnalyticsGate({ children, title }: PropsWithChildren<{ title: string }>) {
  useLanguage();
  const { activeClub, currentMembership } = useClub();
  const { isDemo } = useAuth();
  const access = useClubAnalyticsAccess();
  if (access.data === true) return children;
  return <Screen>
    <Heading title={t(title)} subtitle={activeClub?.name ?? ''} />
    {access.isLoading ? <Body>{t('Comprobando acceso Prémium…')}</Body> : access.error ? <>
      <Message error>{t('No se pudo comprobar el acceso Prémium.')}</Message>
      <Button secondary label="Reintentar" onPress={access.reload} />
    </> : access.data === false || isDemo ? <Card title={t('⭐ Funcionalidad Prémium')}>
      <Body>{t('Disponible para todos los miembros de un club con Prémium activo.')}</Body>
      {!isDemo && currentMembership?.role === 'admin' ? <Button label={t('Ver Prémium')} onPress={() => router.navigate('/premium')} /> : null}
    </Card> : null}
  </Screen>;
}

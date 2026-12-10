import { clubPickerHref, useClubPickerFlow } from '@/features/clubs/picker-navigation';
import { AppVersion } from '@/components/app-version';
import { t, useLanguage } from '@/features/i18n/runtime';
import { Text, View } from 'react-native';
import { ClubCrest } from '@/features/clubs/club-crest';
import { colors } from '@/theme';
import { useCallback, useRef, useState } from 'react';
import { Redirect, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Body, Button, Card, Heading, Message, Screen } from '@/components/ui';
import { LoadingScreen } from '@/components/loading';
import { AuthAccess } from '@/components/access';
import { useClub } from '@/features/clubs/club-context';
import { useAuth } from '@/features/auth/auth-context';
import { usePendingInvite } from '@/features/invitations/pending-invite-context';
import { logoutErrorMessage } from '@/features/auth/logout';
import { useSessionLogout } from '@/features/auth/use-session-logout';
import { useRequests } from '@/features/join-requests/requests-context';

export default function ClubsScreen() {
  useLanguage();
  return <AuthAccess><ClubSelection /></AuthAccess>;
}
function ClubSelection() {
  const fromPicker = useClubPickerFlow();
  useLanguage();
  const { auto } = useLocalSearchParams<{ auto?: string }>();
  const { availableClubs, ownMemberships, activeClub, selectClub, isLoading, error, reloadClubs } = useClub();
  const { isDemo, isRecovery, session } = useAuth();
  const { pendingInvite, isRestoring: isRestoringInvite } = usePendingInvite();
  const { logout, isSigningOut } = useSessionLogout();
  const [message, setMessage] = useState('');
  const [entering, setEntering] = useState(false);
  const entryInFlight = useRef(false);
  const signedIn = Boolean(session);
  const reloadMemberships = useCallback(() => {
    void reloadClubs().catch(() => undefined);
  }, [reloadClubs]);
  useFocusEffect(useCallback(() => {
    if (fromPicker && signedIn && !isDemo && !isRecovery) reloadMemberships();
  }, [fromPicker, signedIn, isDemo, isRecovery, reloadMemberships]));
  const requests = useRequests();
  const pendingCount = requests.error ? 0 : requests.incoming.length;
  if (isLoading || isRestoringInvite) return <LoadingScreen label={t("Cargando tus clubes…")} />;
  if (auto === '1' && !pendingInvite && availableClubs.length === 1 && activeClub) return <Redirect href="/home" />;

  async function enter(clubId: string) {
    if (entryInFlight.current) return;
    if (isDemo) {
      selectClub(clubId);
      router.replace('/home');
      return;
    }
    entryInFlight.current = true;
    setEntering(true);
    setMessage('');
    try {
      await reloadClubs(clubId);
      router.replace('/home');
    } catch {
      setMessage(t("No se pudo cargar el club seleccionado."));
    } finally {
      entryInFlight.current = false;
      setEntering(false);
    }
  }

  async function leave() {
    setMessage('');
    try { await logout(); }
    catch (error) { setMessage(t(logoutErrorMessage(error))); }
  }
  return <Screen>
    <Heading title={t("Elige tu club")} subtitle={isDemo ? t("Hola, Álex. Estos son tus vestuarios en la demo.") : t("Una cuenta, varios vestuarios independientes.")} />
    {error ? <Card title={t("No se pudieron cargar los clubes")}><Message error>{error}</Message><Button label={t("Reintentar")} onPress={reloadMemberships} /></Card> : null}
    {pendingInvite ? <Button label={t("Continuar invitación")} onPress={() => router.push(clubPickerHref('/invite', fromPicker))} /> : null}
    {availableClubs.map((club) => <Card key={club.id}>
      <View style={{flexDirection: 'row', alignItems: 'center', gap: 12}}><Text style={{flex: 1, color: colors.text, fontSize: 20, fontWeight: '700'}}>{club.name}</Text><ClubCrest path={club.crestPath} name={club.name} /></View>
      {club.description ? <Body>{club.description}</Body> : null}
      <Body>{ownMemberships.find((member) => member.clubId === club.id)?.role === 'admin' ? t("Capitán") : t("Jugador")} · {club.timezone}</Body>
      <Button label={t("Entrar al club")} disabled={entering || isSigningOut} onPress={() => { void enter(club.id); }} />
    </Card>)}
    {!availableClubs.length && !error ? <Body>{t("Aún no perteneces a ningún club. Crea uno, busca tu equipo o abre una invitación.")}</Body> : null}
    <Button label={t("Crear un club")} onPress={() => router.push(clubPickerHref('/create-club', fromPicker))} />
    <Button secondary label={t("Buscar clubes")} onPress={() => router.push(clubPickerHref('/search-clubs', fromPicker))} />
    <Button secondary label={t("Notificaciones")} onPress={() => router.push(clubPickerHref('/notifications', fromPicker))} />
    {!isDemo ? <Button secondary label={t("Cambiar mi ID de EA")} onPress={() => router.push(clubPickerHref('/change-ea-id', fromPicker))} /> : null}
    {!isDemo ? <Button secondary label={t("Cambiar mi contraseña")} onPress={() => router.push(clubPickerHref('/change-password', fromPicker))} /> : null}
    <Button secondary label={t("Mis solicitudes")} badge={pendingCount} accessibilityLabel={pendingCount ? t('Mis solicitudes, {{v0}} pendientes de revisión', { v0: pendingCount }) : t('Mis solicitudes')} onPress={() => router.push(clubPickerHref('/my-requests', fromPicker))} />
    {requests.error ? <Message error>{t('No se pudieron actualizar las solicitudes.')}</Message> : null}
    {!isDemo ? <Button secondary label={t("Actualizar mis clubes")} onPress={() => { reloadMemberships(); requests.refresh(); }} /> : null}
    {message ? <Message error>{message}</Message> : null}
    {!isDemo ? <Button secondary label={t("Eliminar mi cuenta")} onPress={() => router.push(clubPickerHref('/delete-account', fromPicker))} /> : null}
    <Button secondary label={t("Política de privacidad")} onPress={() => router.push(clubPickerHref('/privacy', fromPicker))} />
    <Button secondary disabled={isSigningOut} label={isDemo ? t("Volver a la bienvenida") : t("Cerrar sesión")} onPress={() => { void leave(); }} />
    <AppVersion />
  </Screen>;
}

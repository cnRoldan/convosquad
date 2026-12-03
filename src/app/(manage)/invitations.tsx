import { t, useLanguage } from '@/features/i18n/runtime';
import { useCallback, useEffect, useRef, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Platform, Share, StyleSheet, View } from 'react-native';
import * as Linking from 'expo-linking';
import { Body, Button, Card, DemoNotice, Field, Heading, Message, Screen } from '@/components/ui';
import { useAuth } from '@/features/auth/auth-context';
import { useClub } from '@/features/clubs/club-context';
import { completeFirstClubGuideStep } from '@/features/clubs/first-club-guide-storage';
import { FirstClubCoachMark, useFirstClubGuide } from '@/features/clubs/first-club-guide';
import { colors } from '@/theme';
import { createClubInvitation, listClubInvitations, revokeClubInvitation } from '@/features/invitations/service';
import { invitationUrl, invitationWebBase } from '@/features/invitations/links';
import { useResource } from '@/hooks/use-resource';
import { formatMatchDate } from '@/lib/format';
import { backendErrorMessage } from '@/lib/backend-result';

export default function InvitationsScreen() {
  useLanguage();
  const { session, isDemo } = useAuth();
  const { guide } = useLocalSearchParams<{ guide?: string }>();
  const { activeClub, hasCurrentCallUp } = useClub();
  const clubId = activeClub?.id;
  const userId = session?.user.id;
  const scope = `${userId ?? ''}:${clubId ?? ''}`;
  const guided = useFirstClubGuide(guide === 'first-club' && userId && clubId && !isDemo ? { userId, clubId } : null, hasCurrentCallUp);
  const [shareBusy, setShareBusy] = useState(false);
  const [coachError, setCoachError] = useState('');
  const shareTarget = useRef<View>(null);
  const [shareLayout, setShareLayout] = useState(0);
  const measureShare = useCallback(() => setShareLayout(revision => revision + 1), []);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const [hours, setHours] = useState('24');
  const [uses, setUses] = useState('1');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [generated, setLink] = useState<{ id: string; url: string; scope: string } | null>(null);
  // Keep the secret only in this screen's memory, scoped to this account and club.
  const link = generated?.scope === scope ? generated : null;
  const showShareCoach = Boolean(link) && guided.step === 'share';
  const showCountHelp = guided.step === 'invite' || (guided.step === 'share' && !link);
  const canContinueGuide = Boolean(link) && (guided.step === 'call-up' || guided.step === 'roster');
  const load = useCallback(() => clubId ? listClubInvitations(clubId) : Promise.resolve([]), [clubId]);
  const invitations = useResource(`invitations:${session?.user.id}:${clubId}`, load, Boolean(session && clubId) && !isDemo);
  async function create() {
    if (!clubId || isDemo || busy) return;
    if (!/^[0-9]+$/.test(hours) || Number(hours) < 1 || Number(hours) > 720) return setMessage(t("La caducidad debe estar entre 1 y 720 horas."));
    if (!/^[0-9]+$/.test(uses) || Number(uses) < 1 || Number(uses) > 100) return setMessage(t("Permite entre 1 y 100 incorporaciones."));
    setBusy(true);
    setMessage('');
    try {
      const base = invitationWebBase(process.env.EXPO_PUBLIC_INVITE_BASE_URL);
      const invitation = await createClubInvitation(clubId, Number(hours), Number(uses));
      const url = invitationUrl(base, { clubId, token: invitation.token });
      if (userId) await completeFirstClubGuideStep(userId, clubId, 'invite').catch(() => false);
      setCoachError('');
      setLink({ id: invitation.id, url, scope });
      if (guide === 'first-club') await guided.refresh();
      setMessage(t("Invitación creada. Comparte este enlace; no podrás recuperarlo al salir de esta pantalla."));
      invitations.reload();
    } catch (error) { setMessage(backendErrorMessage(error)); }
    finally { setBusy(false); }
  }
  async function revoke(id: string) {
    if (isDemo || busy) return;
    setBusy(true);
    try { await revokeClubInvitation(id); if (link?.id === id) setLink(null); setMessage(t("Invitación revocada.")); invitations.reload(); }
    catch (error) { setMessage(backendErrorMessage(error)); }
    finally { setBusy(false); }
  }
  async function finishShareHandoff() {
    if (!showShareCoach || !userId || !clubId) return;
    await completeFirstClubGuideStep(userId, clubId, 'share').catch(() => false);
    await guided.refresh();
  }
  async function share() {
    if (!link || shareBusy) return;
    setShareBusy(true);
    setCoachError('');
    try {
      const result = await Share.share({ message: t("Únete a {{v0}} en ConvoSquad: {{v1}}", { v0: activeClub?.name ?? t("mi club"), v1: `\n${link.url}` }) });
      if (result?.action !== Share.dismissedAction) await finishShareHandoff();
    } catch {
      const failure = t("No se pudo abrir el menú para compartir. Prueba «Abrir WhatsApp».");
      if (showShareCoach) setCoachError(failure);
      else setMessage(failure);
    } finally { setShareBusy(false); }
  }
  async function openWhatsApp() {
    if (!link || shareBusy) return;
    setShareBusy(true);
    setCoachError('');
    try {
      const url = `https://wa.me/?text=${encodeURIComponent(t("Únete a {{v0}}: {{v1}}", { v0: activeClub?.name ?? t("mi club"), v1: `\n${link.url}` }))}`;
      // expo-linking replaces the tab on web. A separate tab keeps this guide
      // and the in-memory link available when the user returns from WhatsApp.
      if (Platform.OS === 'web' && showShareCoach) window.open(url, '_blank', 'noopener,noreferrer');
      else await Linking.openURL(url);
      // Opening the handoff does not send anything to a recipient.
      await finishShareHandoff();
    } catch {
      const failure = t("No se pudo abrir WhatsApp en este dispositivo.");
      if (showShareCoach) setCoachError(failure);
      else setMessage(failure);
    } finally { setShareBusy(false); }
  }
  return <Screen>
    <Heading title={t("Invita a tu equipo")} subtitle={activeClub?.name ?? ''}
      action={showCountHelp || canContinueGuide ? <Button secondary label={t('Saltar guía')} disabled={busy || shareBusy} onPress={guided.skip} /> : undefined} />
    {isDemo ? <DemoNotice /> : null}
    <Field label={t("Caducidad en horas")} value={hours} onChangeText={setHours} keyboardType="number-pad" editable={!busy} />
    <View style={showCountHelp ? styles.guideField : undefined}>
      {guided.step === 'share' && !link ? <Body>{t('Por seguridad, el enlace no se conserva al salir. Puedes generar otro para continuar.')}</Body> : null}
      {showCountHelp ? <Body>{t('Elige cuántos jugadores podrán incorporarse con este enlace.')}</Body> : null}
      <Field label={t("Número máximo de incorporaciones")} value={uses} onChangeText={setUses} keyboardType="number-pad" editable={!busy} />
    </View>
    <Button label={busy ? t("Un momento…") : t("Generar invitación")} disabled={isDemo || busy} onPress={() => { void create(); }} />
    {message ? <Message>{message}</Message> : null}
    {link ? <Card title={t("Comparte tu invitación")}>
      <Body>{t("El enlace permite incorporarse sin aprobación adicional. Compártelo solo con los jugadores que quieres invitar.")}</Body>
      <Body>{t("Este enlace se puede abrir sin instalar la app. Permite continuar en el navegador o descargar ConvoSquad.")}</Body>
      <Button label={t("Compartir enlace")} disabled={shareBusy} onPress={() => { void share(); }} />
      <View ref={shareTarget} collapsable={false} onLayout={measureShare}>
        <Button secondary label={t("Abrir WhatsApp")} disabled={shareBusy} onPress={() => { void openWhatsApp(); }} />
      </View>
      {showShareCoach ? <FirstClubCoachMark step="share" target={shareTarget} targetLayout={shareLayout}
        actionLabel={t('Abrir WhatsApp')} body={t('Abre WhatsApp y selecciona a quién enviarle el enlace. El envío lo haces allí.')}
        note={coachError} busy={shareBusy} onFollow={() => { void openWhatsApp(); }} onSkip={guided.skip}
        alternative={{ label: t('Compartir enlace'), onPress: () => { void share(); } }} /> : null}
      {canContinueGuide ? <Button secondary label={t('Seguir con la guía')} onPress={() => router.dismissTo('/home')} /> : null}
    </Card> : null}
    {invitations.isLoading ? <Body>{t("Cargando invitaciones…")}</Body> : null}
    {invitations.error ? <Message error>{invitations.error}</Message> : null}
    {invitations.data?.map((invitation) => {
      const expired = new Date(invitation.expires_at).getTime() <= now;
      const status = invitation.revoked_at ? t("Revocada") : expired ? t("Caducada") : invitation.uses >= invitation.max_uses ? t("Agotada") : t("Activa");
      return <Card key={invitation.id} title={status}>
        <Body>{invitation.uses} {t("de")} {invitation.max_uses} {t("incorporaciones · caduca")} {formatMatchDate(invitation.expires_at, activeClub?.timezone)}</Body>
        {!invitation.revoked_at ? <Button secondary label={t("Revocar invitación")} disabled={busy} onPress={() => { void revoke(invitation.id); }} /> : null}
      </Card>;
    })}
    {invitations.data?.length === 0 ? <Body>{t("Aún no hay invitaciones.")}</Body> : null}
  </Screen>;
}

const styles = StyleSheet.create({ guideField: { borderWidth: 1, borderColor: colors.primary, borderRadius: 16, padding: 10, gap: 6 } });

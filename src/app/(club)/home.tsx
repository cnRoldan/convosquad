import { useClubAnalyticsAccess } from '@/features/clubs/premium-analytics';
import { LatestChronicleCard } from '@/features/call-ups/latest-chronicle-card';
import { t, useLanguage } from '@/features/i18n/runtime';
import { router, useFocusEffect, usePathname } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';

import { Body, Button, Card, Heading, Screen } from '@/components/ui';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { useClub } from '@/features/clubs/club-context';
import { clubGuideLabel, FirstClubCoachMark, useFirstClubGuide } from '@/features/clubs/first-club-guide';
import { leaveClub } from '@/features/clubs/service';
import { useAuth } from '@/features/auth/auth-context';
import { backendErrorMessage } from '@/lib/backend-result';
import { formatCallUpStart } from '@/lib/format';
import { callUpStatusLabel } from '@/features/call-ups/lifecycle';
import { CallUpStatusLabel } from '@/features/call-ups/status-label';
import { clubLocalDateTime } from '@/features/call-ups/local-time';
import type { CallUp } from '@/features/clubs/types';
import { homeCallUpPosition, type HomeGuestSummary } from '@/features/call-ups/home-call-up';
import { getHomeGuestSummary } from '@/features/call-ups/service';
import { useCallUpSync } from '@/features/call-ups/use-call-up-sync';
import { colors } from '@/theme';
import { MyPlayerNotice } from '@/features/players/my-player-notice';
import { listRatingCalls } from '@/features/ratings/service';
import { ratingWindowOpen } from '@/features/ratings/window';
import { useResource } from '@/hooks/use-resource';
import { DashboardClubLink, DashboardClubRecords } from '@/features/competitions/dashboard';

export default function HomeScreen() {
  useLanguage();
  const { isDemo, session } = useAuth();
  const pathname = usePathname();
  const analyticsAccess = useClubAnalyticsAccess();
  const [clock, setClock] = useState(Date.now);
  const { activeClub, currentMembership, roster, upcomingCallUp, hasCurrentCallUp, rosterLoading, hasRosterData, rosterError, refreshRoster, notice, reloadClubs } = useClub();
  // Polling keeps the current club data; only the first load needs placeholders.
  const rosterPending = rosterLoading && !hasRosterData;
  const callUpPosition = upcomingCallUp ? homeCallUpPosition(upcomingCallUp, clock) : null;
  const today = callUpPosition === 'today' ? upcomingCallUp : null;
  const [confirmingLeave, setConfirmingLeave] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [leaveError, setLeaveError] = useState('');
  const clubId = activeClub?.id;
  const admin = currentMembership?.role === 'admin';
  const guide = useFirstClubGuide(admin && !isDemo && session && clubId ? { userId: session.user.id, clubId } : null, hasCurrentCallUp);
  const guideTarget = useRef<View>(null);
  const [guideTargetLayout, setGuideTargetLayout] = useState(0);
  const measureGuideTarget = useCallback(() => setGuideTargetLayout(value => value + 1), []);
  const loadRatingCalls = useCallback(() => clubId ? listRatingCalls(clubId) : Promise.resolve([]), [clubId]);
  const ratingsEnabled = Boolean(session && clubId && admin && !isDemo);
  const ratingCalls = useResource(`home-rating-call:${session?.user.id}:${clubId}`, loadRatingCalls, ratingsEnabled);
  const { reload: reloadRatingCalls } = ratingCalls;
  const ratingCall = ratingCalls.error ? undefined : ratingCalls.data?.[0];
  const guestCallId = upcomingCallUp?.id;
  const loadGuests = useCallback(() => guestCallId ? getHomeGuestSummary(guestCallId) : Promise.resolve(null), [guestCallId]);
  const guests = useResource(`home-guests:${session?.user.id}:${clubId}:${guestCallId}`, loadGuests,
    Boolean(session && clubId && guestCallId && !isDemo && callUpPosition !== 'ended'));
  const { reload: reloadGuests } = guests;
  const refreshHome = useCallback(() => { refreshRoster(); reloadGuests(); }, [refreshRoster, reloadGuests]);
  useFocusEffect(useCallback(() => { refreshHome(); reloadRatingCalls(); }, [refreshHome, reloadRatingCalls]));
  useCallUpSync(`home:${session?.user.id}:${activeClub?.id}`, activeClub?.id, Boolean(session && activeClub && !isDemo && pathname === '/home'), refreshHome, guests.data !== null && !guests.error);
  useEffect(() => {
    if (pathname !== '/home') return;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [pathname]);
  useEffect(() => {
    if (pathname !== '/home' || !ratingsEnabled) return;
    const timer = setInterval(reloadRatingCalls, 60000);
    return () => clearInterval(timer);
  }, [pathname, ratingsEnabled, reloadRatingCalls]);
  async function leaveCurrentClub() {
    if (!clubId || currentMembership?.role !== 'player' || leaving || isDemo) return;
    setLeaving(true); setLeaveError('');
    try {
      await leaveClub(clubId);
      setConfirmingLeave(false);
      await reloadClubs();
      router.replace('/clubs');
    } catch (error) { setLeaveError(backendErrorMessage(error)); }
    finally { setLeaving(false); }
  }
  return (
    <Screen>
      <Heading title={activeClub?.name ?? t("Tu club")} subtitle={t("Tu rol: {{v0}}.", { v0: currentMembership?.role === 'admin' ? t("capitán") : t("jugador") })} />
      {clubId && !rosterError ? <Card title={t("Convocatoria")}>
        {today ? <HomeCallUpDetails call={today} clock={clock} guests={guests.error ? null : guests.data} />
          : !hasRosterData ? <Body>{t("Cargando convocatoria…")}</Body>
          : <Body>{t("No hay convocatoria disponible para hoy.")}</Body>}
      </Card> : null}
      {notice ? <Body>{notice}</Body> : null}
      {rosterPending ? <Body>{t("Cargando datos del vestuario…")}</Body> : null}
      {rosterError ? <Card title={t("No se pudieron cargar los datos")}><Body>{rosterError}</Body><Button label={t("Reintentar")} onPress={refreshRoster} /></Card> : null}
      <MyPlayerNotice guideAction={guide.step === 'profile' ? <View ref={guideTarget} collapsable={false} onLayout={measureGuideTarget}>
        <Button label={clubGuideLabel(guide.step)} onPress={guide.follow} />
      </View> : null} />
      {session && clubId && currentMembership && !isDemo && analyticsAccess.data === true ? <LatestChronicleCard key={`chronicle:${session.user.id}:${clubId}:${admin}`} clubId={clubId} captain={admin} /> : null}
      <Card title={t("El vestuario")}>
        {!rosterPending && !rosterError ? <Body>{t("{{v0}} jugadores en plantilla", { v0: roster.length })}</Body> : null}
        {guide.step === 'roster' ? <View ref={guideTarget} collapsable={false} onLayout={measureGuideTarget}>
          <Button label={clubGuideLabel(guide.step)} onPress={guide.follow} />
        </View> : <Button secondary label={t("Ver plantilla")} onPress={() => router.navigate('/roster')} />}
        {guide.step === 'invite' || guide.step === 'share' ? <View ref={guideTarget} collapsable={false} onLayout={measureGuideTarget}>
          <Button label={clubGuideLabel(guide.step)} onPress={guide.follow} />
        </View> : null}
      </Card>
      {upcomingCallUp && callUpPosition === 'upcoming' ? <Card title={t("Próxima convocatoria")}>
        <HomeCallUpDetails call={upcomingCallUp} clock={clock} guests={guests.error ? null : guests.data} />
      </Card> : null}
      {ratingsEnabled && !rosterPending && ratingCall && ratingWindowOpen(ratingCall, clock) ? (
        <Card title={t('Valoración de jugadores')}
          subtitle={t('Convocatoria · {{v0}}', { v0: formatCallUpStart(ratingCall.starts_at, ratingCall.timezone) })}>
          <Body>{t('Aún estás a tiempo de valorar a tus jugadores.')}</Body>
          <Button secondary label={t('Valorar jugadores')} onPress={() => router.push({ pathname: '/call-up-ratings', params: { id: ratingCall.id } })} />
        </Card>
      ) : null}
      {guide.step === 'call-up' ? <View ref={guideTarget} collapsable={false} onLayout={measureGuideTarget}>
        <Button label={clubGuideLabel(guide.step)} onPress={guide.follow} />
      </View> : admin && !hasCurrentCallUp && !rosterPending && !rosterError ? <Button secondary label={t("Crear convocatoria")} onPress={() => router.push('/create-call-up')} /> : null}
      {guide.step ? <FirstClubCoachMark key={guide.step} step={guide.step} target={guideTarget} targetLayout={guideTargetLayout} onFollow={guide.follow} onSkip={guide.skip} /> : null}
      {clubId && !isDemo ? <><DashboardClubLink clubId={clubId} admin={admin} /><DashboardClubRecords clubId={clubId} /></> : null}
      {currentMembership?.role === 'player' && !isDemo ? <Button secondary label={t("Abandonar club")} disabled={leaving} onPress={() => { setLeaveError(''); setConfirmingLeave(true); }} /> : null}
      {leaveError ? <Body>{leaveError}</Body> : null}
      {isDemo ? <Button secondary label={t("Cambiar de club")} onPress={() => router.replace('/clubs')} /> : null}
      {isDemo ? <Body>{t("Estás explorando un club de ejemplo.")}</Body> : null}
      <ConfirmDialog visible={confirmingLeave} title={t("¿Abandonar {{v0}}?", { v0: activeClub?.name ?? t("este club") })}
        description={t("Dejarás de pertenecer al club y tu ficha saldrá de la plantilla. Las convocatorias anteriores conservarán tu historial.")}
        confirmLabel={t("Abandonar club")} busy={leaving} onCancel={() => setConfirmingLeave(false)} onConfirm={() => { void leaveCurrentClub(); }} />
    </Screen>
  );
}


function HomeCallUpDetails({ call, clock, guests }: { call: CallUp; clock: number; guests: HomeGuestSummary | null }) {
  return <>
    <Body>{formatCallUpStart(call.startsAt, call.timezone)} · {call.timezone}</Body>
    <Body><CallUpStatusLabel label={callUpStatusLabel({ status: call.status ?? 'open', closes_at: call.closesAt ?? null, ends_at: call.endsAt ?? null,
      local_date: clubLocalDateTime(call.timezone, new Date(call.startsAt)).date, timezone: call.timezone }, clock)} /></Body>
    <Text accessibilityLiveRegion="polite" style={{ color: colors.primary, fontSize: 18, fontWeight: '700' }}>{t("Jugadores: {{v0}}/{{v1}}", {
      v0: call.responses.filter(player => player.status === 'available').length, v1: call.responses.length,
    })}</Text>
    {guests && guests.trials.total > 0 ? <Text testID="home-guest-trials" accessibilityLiveRegion="polite" style={{ color: colors.orange, fontSize: 16, fontWeight: '700' }}>
      {t("Pruebas: {{v0}}/{{v1}}", { v0: guests.trials.available, v1: guests.trials.total })}
    </Text> : null}
    {guests && guests.aids.total > 0 ? <Text testID="home-guest-aids" accessibilityLiveRegion="polite" style={{ color: colors.orange, fontSize: 16, fontWeight: '700' }}>
      {t("Ayudas: {{v0}}/{{v1}}", { v0: guests.aids.available, v1: guests.aids.total })}
    </Text> : null}
    <Button label={t("Ver convocatoria")} onPress={() => router.navigate({ pathname: '/call-up', params: { id: call.id } })} />
  </>;
}

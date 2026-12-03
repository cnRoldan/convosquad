import { DateTimeField } from '@/components/date-time-field';
import { t, useLanguage, intlLocale } from '@/features/i18n/runtime';
import { endInstant } from '@/features/call-ups/end-time';
import { closingInstant } from '@/features/call-ups/closing-time';
import { useCallback, useState } from 'react';
import { Switch } from 'react-native';
import { lastNoticeInstant } from '@/features/call-ups/last-notice';
import { router, useLocalSearchParams } from 'expo-router';
import { Body, Button, DemoNotice, Heading, Message, Screen } from '@/components/ui';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { useAuth } from '@/features/auth/auth-context';
import { useClub } from '@/features/clubs/club-context';
import { completeFirstClubGuideStep, deferFirstClubGuideCallUp } from '@/features/clubs/first-club-guide-storage';
import { useFirstClubGuide } from '@/features/clubs/first-club-guide';
import { readClubActivation } from '@/features/clubs/service';
import { useResource } from '@/hooks/use-resource';
import { backendErrorMessage } from '@/lib/backend-result';
import { firstRecurringDate, localWeekday, weeklyDays } from '@/features/call-ups/recurrence';
import { WeekdaySelector } from '@/features/call-ups/weekday-selector';
import { createRecurringCallUp } from '@/features/call-ups/recurring-service';
import { createCallUp } from '@/features/call-ups/service';
import { clubLocalTimeToInstant, clubLocalDateTime } from '@/features/call-ups/local-time';
import { callUpErrorMessage } from '@/features/call-ups/availability';
import { formatCallUpDay, formatCallUpStart } from '@/lib/format';
import { MyPlayerNotice } from '@/features/players/my-player-notice';
import { useClubActivationDialog } from '@/features/billing/club-activation-dialog';
export default function CreateCallUpScreen() {
  useLanguage();
  const { isDemo, session } = useAuth(); const { activeClub, currentMembership, refreshRoster, hasCurrentCallUp } = useClub();
  const { guide } = useLocalSearchParams<{ guide?: string }>();
  const guided = useFirstClubGuide(guide === 'first-club' && session && activeClub && !isDemo
    ? { userId: session.user.id, clubId: activeClub.id } : null, hasCurrentCallUp);
  const clubId = activeClub?.id;
  const loadActivation = useCallback(() => readClubActivation(clubId!), [clubId]);
  const inGuide = guided.step === 'call-up';
  const activation = useResource(`guide-activation:${session?.user.id}:${clubId}`, loadActivation, inGuide);
  const [deniedScope, setDeniedScope] = useState<string | null>(null);
  const [activationScope, setActivationScope] = useState<string | null>(null);
  const userId = session?.user.id;
  const scope = userId && clubId && currentMembership?.role === 'admin' && !isDemo ? JSON.stringify([userId, clubId]) : null;
  const requiresActivation = Boolean(scope && (deniedScope === scope || activation.data?.canCreateCallUps === false));
  const blockedInGuide = inGuide && requiresActivation;
  const showActivation = Boolean(scope && activationScope === scope);
  const [date, setDate] = useState(() => clubLocalDateTime(activeClub?.timezone ?? 'Europe/Madrid').date); const [time, setTime] = useState('21:50'); const [instant, setInstant] = useState<string | null>(null);
  const [repeating, setRepeating] = useState(false);
  const [weekdays, setWeekdays] = useState<number[]>([localWeekday(date)]);
  const [noticeTime, setNoticeTime] = useState('18:45'); const [noticeEnabled, setNoticeEnabled] = useState(true);
  const [noticeInstant, setNoticeInstant] = useState<string | null>(null);
  const [closingEnabled, setClosingEnabled] = useState(true);
  const [closingTime, setClosingTime] = useState('19:00');
  const [closesAt, setClosesAt] = useState<string | null>(null);
  const [evaluationEnabled, setEvaluationEnabled] = useState(true);
  const [endTime, setEndTime] = useState('00:00');
  const [endsAt, setEndsAt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false); const [message, setMessage] = useState('');
  const activationDialog = useClubActivationDialog(showActivation && userId && clubId ? { userId, clubId } : null, () => {
    setDeniedScope(null);
    setActivationScope(null);
    setMessage('');
    activation.reload();
  });
  const firstDate = repeating ? firstRecurringDate(date.trim(), weekdays) : date.trim();
  const shiftsDate = Boolean(repeating && firstDate && firstDate !== date.trim());
  const effectiveDateNotice = shiftsDate && firstDate ? t('La fecha elegida no coincide con los días de repetición. La primera convocatoria será el {{v0}}.', { v0: formatCallUpDay(firstDate) }) : '';
  function preview() {
    if (!activeClub || activation.isLoading) return;
    if (requiresActivation && scope) { setActivationScope(scope); return; }
    try {
      setMessage('');
      if (repeating && !weekdays.length) throw new Error(t('Selecciona al menos un día de la semana.'));
      if (!firstDate) throw new Error(t('Revisa la fecha y hora.'));
      const start = clubLocalTimeToInstant(firstDate, time.trim(), activeClub.timezone);
      if (repeating && Date.parse(start) <= Date.now()) throw new Error(t('Elige una primera convocatoria futura.'));
      const notice = lastNoticeInstant(noticeEnabled, firstDate, noticeTime, activeClub.timezone, start);
      const closing = closingInstant(closingEnabled, firstDate, closingTime, activeClub.timezone, start, notice);
      if (closing && Date.parse(closing) <= Date.now()) throw new Error(t("Elige una hora de cierre que todavía no haya pasado."));
      setEndsAt(endInstant(firstDate, endTime, activeClub.timezone, start));
      setNoticeInstant(notice); setClosesAt(closing);
      setInstant(start);
    }
    catch (error) { setMessage(error instanceof Error ? error.message : t("Revisa la fecha y hora.")); }
  }
  async function submit() {
    if (!activeClub || !instant || isDemo || busy) return;
    setBusy(true);
    try {
      const call = repeating ? await createRecurringCallUp({ clubId: activeClub.id, firstDate: clubLocalDateTime(activeClub.timezone, new Date(instant)).date, weekdays, startTime: time.trim(), endTime, noticeTime: noticeEnabled ? noticeTime : null, closingTime: closingEnabled ? closingTime : null, ratingsEnabled: evaluationEnabled }) : await createCallUp(activeClub.id, instant, 'open', noticeInstant, closesAt, endsAt, evaluationEnabled);
      const markedGuide = session?.user.id && await completeFirstClubGuideStep(session.user.id, activeClub.id, 'call-up').catch(() => false);
      refreshRoster();
      if (guide === 'first-club' && markedGuide) router.dismissTo('/home');
      else router.replace({ pathname: '/call-up', params: { id: call.id } });
    }
    catch (error) {
      if (scope && typeof error === 'object' && error !== null && 'code' in error && error.code === 'P0045') {
        setDeniedScope(scope);
        setActivationScope(scope);
      } else setMessage(t(callUpErrorMessage(error)));
    }
    finally { setBusy(false); setInstant(null); }
  }
  async function continueToRoster() {
    if (!session || !clubId || busy || !blockedInGuide) return;
    setBusy(true);
    setMessage('');
    try {
      if (await deferFirstClubGuideCallUp(session.user.id, clubId)) router.dismissTo('/home');
      else await guided.refresh();
    } catch (error) { setMessage(backendErrorMessage(error)); }
    finally { setBusy(false); }
  }
  return <Screen>
    <Heading title={t("Crear convocatoria")} subtitle={activeClub?.name ?? ''}
      action={guided.step === 'call-up' ? <Button secondary label={t('Saltar guía')} disabled={busy} onPress={guided.skip} /> : undefined} />
    <MyPlayerNotice />
    {isDemo ? <DemoNotice /> : null}
    {blockedInGuide ? <>
      <Body>{t('Este club necesita activación para publicar convocatorias. Puedes continuar con la guía y crearla más adelante.')}</Body>
      <Button secondary label={t('Continuar a Plantilla')} disabled={busy} onPress={() => { void continueToRoster(); }} />
    </> : null}
    <Body>{t("Horario del club: {{v0}}. Se conservará una fotografía de la plantilla y las pruebas activas. AYUDAS comenzará vacía.", { v0: activeClub?.timezone })}</Body>
    <Body>{t('Repetir cada semana')}</Body>
    <Switch accessibilityLabel={t('Repetir convocatoria cada semana')} value={repeating} onValueChange={setRepeating} disabled={busy} />
    {repeating ? <>
      <Body>{t('Días de la semana')}</Body>
      <WeekdaySelector value={weekdays} onChange={setWeekdays} disabled={busy} />
      <Body>{t('La primera convocatoria se publica al confirmar. Las siguientes se publican desde el día anterior, pero solo cuando haya terminado la convocatoria anterior.')}</Body>
      <Body>{t('La fecha indica desde cuándo repetir; se elegirá el primer día seleccionado a partir de ella.')}</Body>
    </> : null}
    <DateTimeField mode="date" label={t("Fecha (AAAA-MM-DD)")} value={date} onChange={setDate} disabled={busy} />
    {effectiveDateNotice ? <Message>{effectiveDateNotice}</Message> : null}
    <DateTimeField mode="time" label={t("Hora de convocatoria (HH:mm)")} value={time} onChange={setTime} disabled={busy} />
    <Body>{t("Cerrar la votación automáticamente")}</Body>
    <Switch accessibilityLabel={t("Cierre automático de votación")} value={closingEnabled} onValueChange={setClosingEnabled} disabled={busy} />
    {closingEnabled ? <DateTimeField mode="time" label={t("Hora de cierre de votación (HH:mm)")} value={closingTime} onChange={setClosingTime} disabled={busy} /> : null}
    <Body>{t("Se usa la zona horaria de la convocatoria. Al cerrar ya no se podrán enviar ni cambiar votos.")}</Body>
    <Body>{t("Enviar un último aviso a quienes sigan sin responder")}</Body>
    <Switch accessibilityLabel={t("Enviar último aviso para votar")} value={noticeEnabled} onValueChange={setNoticeEnabled} disabled={busy} />
    {noticeEnabled ? <DateTimeField mode="time" label={t("Último aviso para votar (HH:mm)")} value={noticeTime} onChange={setNoticeTime} disabled={busy} /> : null}
    <Body>{t("Hora del club. Si el aviso ya ha pasado, se enviará en la próxima ejecución del servicio, antes de la convocatoria.")}</Body>
    <DateTimeField mode="time" label={t("Hora de finalización (HH:mm)")} value={endTime} onChange={setEndTime} disabled={busy} />
    <Body>{t("Hora del club. Si es anterior o igual al inicio, se usará el día siguiente. A esa hora la convocatoria pasará al historial.")}</Body>
    <Body>{t("Habilitar valoración de jugadores")}</Body>
    <Switch accessibilityLabel={t("Habilitar valoración de jugadores")} value={evaluationEnabled} onValueChange={setEvaluationEnabled} disabled={busy} />
    {evaluationEnabled ? <Body>{t("Las valoraciones se abrirán al finalizar la convocatoria. En ese momento avisaremos a los capitanes.")}</Body> : null}
    {message ? <Message error>{message}</Message> : null}
    <Button label={t("Revisar convocatoria")} disabled={busy || isDemo || activation.isLoading} onPress={preview} />
    <Button secondary label={t("Convocatorias periódicas")} disabled={busy} onPress={() => router.push('/recurring-call-ups')} />
    <Button secondary label={t("Volver a convocatoria")} disabled={busy} onPress={() => router.dismissTo('/call-up')} />
    {showActivation ? <ConfirmDialog visible title={activationDialog.title} description={activationDialog.description}
      dialogName={activationDialog.title} confirmLabel={activationDialog.confirmLabel} cancelLabel={t('Cerrar')}
      busy={activationDialog.busy} disabled={activationDialog.disabled}
      onCancel={() => setActivationScope(null)} onConfirm={activationDialog.onConfirm}>
      {activationDialog.children}
    </ConfirmDialog> : <ConfirmDialog visible={Boolean(instant)} title={t("Crear convocatoria abierta")} description={(effectiveDateNotice ? effectiveDateNotice + ' ' : '') + (repeating ? t('Repetición semanal: {{v0}}. ' , { v0: weeklyDays(intlLocale()).filter(day => weekdays.includes(day.value)).map(day => day.name).join(', ') }) : '') + t("Inicio de la sesión: {{v0}} · {{v1}}. {{v3}}{{v4}}{{v5}}", { v0: instant ? formatCallUpStart(instant, activeClub?.timezone ?? 'Europe/Madrid') : '', v1: activeClub?.timezone, v5: (endsAt ? t("Finalización: {{v0}}. ", { v0: new Date(endsAt).toLocaleString(intlLocale(), { timeZone: activeClub?.timezone ?? 'Europe/Madrid' }) }) : '') + (evaluationEnabled ? t("Las valoraciones se abrirán al finalizar la convocatoria. ") : '') + t("Se respetarán las decisiones mantenidas; el resto comenzará sin responder. Las pruebas serán informativas."), v3: closingEnabled ? t("Cierre de votación a las {{v0}}. ", { v0: closingTime }) : t("Sin cierre automático. "), v4: noticeEnabled ? t("Último aviso para votar a las {{v0}}. ", { v0: noticeTime }) : t("Sin último aviso. ") })} busy={busy} confirmLabel={shiftsDate && firstDate ? t("Crear para el {{v0}}", { v0: formatCallUpDay(firstDate) }) : t("Crear convocatoria")} onCancel={() => setInstant(null)} onConfirm={() => { void submit(); }} />}
  </Screen>;
}

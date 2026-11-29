import { DateTimeField } from '@/components/date-time-field';
import { t, useLanguage } from '@/features/i18n/runtime';
import { endInstant } from './end-time';
import { closingInstant } from './closing-time';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Switch, View } from 'react-native';
import { Body, DemoNotice, Message } from '@/components/ui';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { IconButton } from '@/components/icon-button';
import { useAuth } from '@/features/auth/auth-context';
import { useClub } from '@/features/clubs/club-context';
import { clubLocalDateTime, clubLocalTimeToInstant } from './local-time';
import { callUpErrorMessage } from './availability';
import { deleteCancelledCallUp, refreshCallUpRoster, restartCallUp, updateCallUp } from './service';
import { callUpHasEnded, callUpStatusLabel } from './lifecycle';
import { lastNoticeInstant } from './last-notice';
import { CompactPanel } from './compact-panel';
import type { Tables } from '@/types/database';

type Action = 'edit' | 'open' | 'closed' | 'cancelled' | 'refresh' | 'restart' | 'delete';
export function CallUpAdministration({ call, onSaved, onDeleted }: { call: Tables<'call_ups'>; onSaved: (message?: string, reset?: boolean) => void; onDeleted: () => void }) {
  useLanguage();
  const { isDemo } = useAuth(); const { activeClub, currentMembership } = useClub();
  const initial = clubLocalDateTime(call.timezone, new Date(call.starts_at));
  const [date, setDate] = useState(initial.date); const [time, setTime] = useState(initial.time);
  const [noticeTime, setNoticeTime] = useState(call.last_notice_at ? clubLocalDateTime(call.timezone, new Date(call.last_notice_at)).time : '18:45');
  const [closingEnabled, setClosingEnabled] = useState(Boolean(call.closes_at));
  const [closingTime, setClosingTime] = useState(call.closes_at ? clubLocalDateTime(call.timezone, new Date(call.closes_at)).time : '19:00');
  const [noticeEnabled, setNoticeEnabled] = useState(Boolean(call.last_notice_at));
  const [evaluationEnabled, setEvaluationEnabled] = useState(Boolean(call.evaluation_at));
  const [endTime, setEndTime] = useState(call.ends_at ? clubLocalDateTime(call.timezone, new Date(call.ends_at)).time : '00:00');
  const [expanded, setExpanded] = useState(false);
  useFocusEffect(useCallback(() => { setExpanded(false); }, []));
  const [action, setAction] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const admin = currentMembership?.role === 'admin' && activeClub?.id === call.club_id;
  function choose(value: Action) { setError(''); setEvaluationEnabled(Boolean(call.evaluation_at)); setEndTime(call.ends_at ? clubLocalDateTime(call.timezone, new Date(call.ends_at)).time : '00:00'); setClosingEnabled(Boolean(call.closes_at)); setClosingTime(call.closes_at ? clubLocalDateTime(call.timezone, new Date(call.closes_at)).time : '19:00'); setDate(initial.date); setTime(initial.time); setNoticeEnabled(Boolean(call.last_notice_at)); setNoticeTime(call.last_notice_at ? clubLocalDateTime(call.timezone, new Date(call.last_notice_at)).time : '18:45'); setAction(value); }
  async function save() {
    if (!admin || isDemo || busy || !action) return;
    let instant = call.starts_at; let noticeAt = call.last_notice_at; let closesAt = call.closes_at; let endsAt = call.ends_at;
    if (action === 'edit') {
      try { instant = clubLocalTimeToInstant(date.trim(), time.trim(), call.timezone); noticeAt = lastNoticeInstant(noticeEnabled, date, noticeTime, call.timezone, instant); closesAt = closingInstant(closingEnabled, date, closingTime, call.timezone, instant, noticeAt); endsAt = endInstant(date, endTime, call.timezone, instant); }
      catch (cause) { setError(cause instanceof Error ? cause.message : "Revisa la fecha y hora."); return; }
    }
    setBusy(true); setError('');
    try {
      const refreshing = action === 'refresh' || (action === 'open' && call.status === 'cancelled');
      if (action === 'delete') { await deleteCancelledCallUp(call.id, call.status_version); setAction(null); onDeleted(); return; }
      if (action === 'restart') await restartCallUp(call.id, call.status_version);
      else if (refreshing) await refreshCallUpRoster(call.id, action === 'open');
      else await updateCallUp(call.id, instant, action === 'edit' ? call.status : action, noticeAt, closesAt, endsAt, evaluationEnabled);
      setAction(null);
      onSaved(action === 'restart' ? "Convocatoria reiniciada. Se respetan las decisiones mantenidas y se ha preparado un nuevo aviso." : refreshing ? "Plantilla de la convocatoria actualizada. Se conservan las respuestas de quienes continúan y las AYUDAS." : undefined, action === 'restart');
    }
    catch (cause) { setError(callUpErrorMessage(cause)); }
    finally { setBusy(false); }
  }
  if (!admin) return null;
  const current = !callUpHasEnded(call);
  const resuming = action === 'open' && call.status === 'cancelled';
  const title = action === 'delete' ? t("Eliminar convocatoria") : action === 'restart' ? t("Reiniciar convocatoria") : action === 'refresh' ? t("Actualizar plantilla") : action === 'edit' ? t("Modificar fecha y hora") : resuming ? t("Reanudar con plantilla actual") : action === 'open' ? (call.status === 'closed' ? t("Abrir votación") : t("Abrir convocatoria")) : action === 'closed' ? t("Cerrar votación") : t("Cancelar convocatoria");
  return <CompactPanel title={t("Administrar convocatoria")} expanded={expanded} onToggle={() => setExpanded(value => !value)} subtle>
    <View style={{ paddingTop: 12, paddingBottom: 6, gap: 12 }}>
    <Body>{t("Estado: {{v0}}. Cerrar la votación conserva la convocatoria activa; cancelarla la anula.", { v0: t(callUpStatusLabel(call)) })}</Body>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {current ? <IconButton icon="restart" label={t("Reiniciar convocatoria")} danger disabled={busy} onPress={() => choose('restart')} /> : null}
      <IconButton icon="edit" label={t("Modificar fecha y hora")} disabled={busy} onPress={() => choose('edit')} />
      {(call.status === 'open' || call.status === 'draft') && current ? <IconButton icon="refresh" label={t("Actualizar plantilla de convocatoria")} disabled={busy} onPress={() => choose('refresh')} /> : null}
      {call.status !== 'open' ? <IconButton icon="play" label={call.status === 'cancelled' ? t("Reanudar con plantilla actual") : call.status === 'closed' ? t("Abrir votación") : t("Abrir convocatoria")} disabled={busy || !current} onPress={() => choose('open')} /> : null}
      {call.status === 'open' || call.status === 'draft' ? <IconButton icon="lock" label={t("Cerrar votación")} disabled={busy} onPress={() => choose('closed')} /> : null}
      {call.status === 'cancelled' ? <IconButton icon="trash" label={t("Eliminar convocatoria")} danger disabled={busy} onPress={() => choose('delete')} /> : null}
      {call.status !== 'cancelled' ? <IconButton icon="cancel" label={t("Cancelar convocatoria")} danger disabled={busy} onPress={() => choose('cancelled')} /> : null}
    </View>
    </View>
    <ConfirmDialog visible={action !== null} title={title} description={action === 'delete' ? t("¿Eliminar definitivamente esta convocatoria? Se borrarán sus votos, ayudas, pruebas y valoraciones. No se puede deshacer. Después podrás crear otra para la misma fecha.") : action === 'restart' ? t("¿Deseas reiniciar la convocatoria? Se eliminarán los votos sin «Mantener decisión» activo. Se actualizará la plantilla y se abrirá la convocatoria con un nuevo aviso. Las AYUDAS se conservarán.") : action === 'refresh' || resuming ? t("Se actualizará la plantilla y se conservarán las respuestas de quienes continúen y las AYUDAS. Se respetarán las decisiones mantenidas; los demás jugadores nuevos empezarán sin responder. Los retirados dejarán de aparecer en esta convocatoria.") : action === 'edit' ? t("Horario del club: {{v0}}. Solo puede existir una convocatoria por fecha local; la fotografía y respuestas se conservarán.", { v0: call.timezone }) : t("Se conservarán los jugadores, respuestas, PRUEBAS y AYUDAS. Solo una convocatoria abierta permite responder.")}
      confirmLabel={title} busy={busy} disabled={isDemo} onCancel={() => setAction(null)} onConfirm={() => { void save(); }}>
      {action === 'restart' ? <Body>{t('Las pruebas y ayudas tendrán que confirmarse de nuevo.')}</Body> : null}
      {action === 'edit' ? <><Body>{t('Si cambias el día, tendrás que volver a confirmar las pruebas y ayudas.')}</Body><DateTimeField mode="date" label={t("Nueva fecha (AAAA-MM-DD)")} value={date} onChange={setDate} disabled={busy} /><DateTimeField mode="time" label={t("Hora de convocatoria (HH:mm)")} value={time} onChange={setTime} disabled={busy} /><Body>{t("Cerrar la votación automáticamente")}</Body><Switch accessibilityLabel={t("Cierre automático de votación")} value={closingEnabled} onValueChange={setClosingEnabled} disabled={busy} />{closingEnabled ? <DateTimeField mode="time" label={t("Hora de cierre de votación (HH:mm)")} value={closingTime} onChange={setClosingTime} disabled={busy} /> : null}<Body>{t("Enviar último aviso para votar")}</Body><Switch accessibilityLabel={t("Enviar último aviso para votar")} value={noticeEnabled} onValueChange={setNoticeEnabled} disabled={busy} />{noticeEnabled ? <DateTimeField mode="time" label={t("Último aviso para votar (HH:mm)")} value={noticeTime} onChange={setNoticeTime} disabled={busy} /> : null}</> : null}
      {action === 'restart' ? <Body>{t('Las pruebas y ayudas tendrán que confirmarse de nuevo.')}</Body> : null}
      {action === 'edit' ? <><Body>{t('Si cambias el día, tendrás que volver a confirmar las pruebas y ayudas.')}</Body><DateTimeField mode="time" label={t("Hora de finalización (HH:mm)")} value={endTime} onChange={setEndTime} disabled={busy} />
        <Body>{t("Hora del club. Si es anterior o igual al inicio, se usará el día siguiente. A esa hora la convocatoria pasará al historial.")}</Body>
        <Body>{t("Habilitar valoración de jugadores")}</Body><Switch accessibilityLabel={t("Habilitar valoración de jugadores")} value={evaluationEnabled} onValueChange={setEvaluationEnabled} disabled={busy} />
        {evaluationEnabled ? <Body>{t("Las valoraciones se abrirán al finalizar la convocatoria. En ese momento avisaremos a los capitanes.")}</Body> : null}</> : null}
      {isDemo ? <DemoNotice /> : null}
      {error ? <Message error>{error}</Message> : null}
    </ConfirmDialog>
  </CompactPanel>;
}

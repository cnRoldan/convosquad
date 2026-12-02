import { t, useLanguage } from '@/features/i18n/runtime';
import { useCallback, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Body, Button, DemoNotice, Field, Heading, Message, Options, Screen } from '@/components/ui';
import { DateTimeField } from '@/components/date-time-field';
import { clubLocalDateTime } from '@/features/call-ups/local-time';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { LoadingScreen } from '@/components/loading';
import { useAuth } from '@/features/auth/auth-context';
import { useClub } from '@/features/clubs/club-context';
import { listTrials, listTrialContacts, promoteTrial, saveTrial, syncTrialToCallUp, trialErrorMessage, withdrawTrial } from '@/features/trials/service';
import { categories, categoryLabels, type RosterCategory } from '@/features/players/categories';
import { PrivatePhoneField } from '@/features/call-ups/private-phone-field';
import { normalizePhone } from '@/features/call-ups/phone';
import type { Tables } from '@/types/database';
import { useResource } from '@/hooks/use-resource';
import { backendErrorMessage } from '@/lib/backend-result';
export default function TrialScreen() {
  useLanguage();
  const { id, returnTo, callUpId } = useLocalSearchParams<{ id: string; returnTo?: string; callUpId?: string }>();
  const { session, isDemo } = useAuth(); const { activeClub } = useClub(); const clubId = activeClub?.id;
  const load = useCallback(async () => {
    if (!clubId) return { trials: [], contacts: [] };
    const [trials, contacts] = await Promise.all([listTrials(clubId, true, true), listTrialContacts(clubId)]);
    return { trials, contacts };
  }, [clubId]);
  const result = useResource(`trial:${session?.user.id}:${clubId}:${id}`, load, Boolean(session && clubId && id !== 'new') && !isDemo);
  if (result.isLoading) return <LoadingScreen label={t("Cargando prueba…")} />;
  const trial = result.data?.trials.find(row => row.id === id);
  if (id !== 'new' && (!trial || trial.status !== 'active')) return <Screen><Message error>{result.error ?? t("La prueba no está activa en este club.")}</Message><Button label={t("Volver a la plantilla")} onPress={() => router.replace('/roster')} /></Screen>;
  return <TrialEditor key={`${session?.user.id}:${clubId}:${id}`} trial={trial ?? null} initialPhone={result.data?.contacts.find(row => row.trial_id === id)?.phone ?? ''} returnToCallUp={returnTo === 'call-up' ? callUpId : undefined} />;
}
function TrialEditor({ trial, initialPhone, returnToCallUp }: { trial: Tables<'club_trials'> | null; initialPhone: string; returnToCallUp: string | undefined }) {
  useLanguage();
  const { isDemo } = useAuth(); const { activeClub, refreshRoster } = useClub(); const clubId = activeClub?.id;
  const [name, setName] = useState(trial?.ea_id ?? '');
  const [phone, setPhone] = useState(initialPhone);
  const [scheduledOn, setScheduledOn] = useState<string | null>(trial?.scheduled_on ?? null);
  const [notes, setNotes] = useState(trial?.notes ?? '');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [promoting, setPromoting] = useState(false);
  const [category, setCategory] = useState<RosterCategory | ''>('');
  const [promotionError, setPromotionError] = useState('');
  const dirty = Boolean(trial && (name.trim() !== trial.ea_id || notes.trim() !== (trial.notes ?? '') || phone !== initialPhone || scheduledOn !== (trial.scheduled_on ?? null)));
  async function save() {
    if (!clubId || busy || isDemo) return;
    if (!name.trim() || name.trim().length > 64) return setMessage(t("Introduce un nombre de hasta 64 caracteres."));
    let normalizedPhone: string | null;
    try { normalizedPhone = normalizePhone(phone); }
    catch (error) { return setMessage(error instanceof Error ? error.message : backendErrorMessage(error)); }
    setBusy(true); setMessage('');
    try {
      const saved = await saveTrial(clubId, { name: name.trim(), notes: notes.trim() || null, phone: normalizedPhone, scheduledOn }, trial?.id);
      if (returnToCallUp && trial) await syncTrialToCallUp(returnToCallUp, saved.id);
      refreshRoster();
      router.replace(returnToCallUp ? { pathname: '/call-up', params: { id: returnToCallUp } } : '/roster');
    }
    catch (error) { setMessage(backendErrorMessage(error)); } finally { setBusy(false); }
  }
  async function confirm() {
    if (!trial || busy || isDemo) return;
    setBusy(true); setMessage('');
    try { await withdrawTrial(trial.id); refreshRoster(); router.replace('/roster'); }
    catch (error) { setMessage(t(trialErrorMessage(error))); }
    finally { setBusy(false); setConfirming(false); }
  }
  async function promote() {
    if (!trial || !category || dirty || busy || isDemo) return;
    setBusy(true); setPromotionError('');
    try {
      await promoteTrial(trial.id, category);
      setPromoting(false); refreshRoster(); router.replace('/roster');
    } catch (error) {
      setPromotionError(typeof error === 'object' && error !== null && 'code' in error && error.code === '23505'
        ? t("Ya hay un jugador de plantilla con ese nombre. Revisa su ficha antes de incorporar esta prueba.")
        : t(trialErrorMessage(error)));
    } finally { setBusy(false); }
  }
  return <Screen>
    <Heading title={trial ? t("Gestionar prueba") : t("Añadir prueba")} subtitle={activeClub?.name ?? ''} />
    {isDemo ? <DemoNotice /> : null}
    <Field label={t("Nombre de la prueba")} value={name} onChangeText={setName} maxLength={64} editable={!busy} />
    <PrivatePhoneField label={t("Teléfono de la prueba (solo capitanes, opcional)")} value={phone} onChangeText={setPhone} editable={!busy} />
    {scheduledOn ? <>
      <DateTimeField label={t('Fecha de la prueba')} value={scheduledOn} mode="date" onChange={setScheduledOn} disabled={busy || isDemo} />
      <Body>{t('Los capitanes con avisos activos recibirán un recordatorio por la mañana (hora del club).')}</Body>
      <Button secondary label={t('Quitar fecha')} disabled={busy || isDemo} onPress={() => setScheduledOn(null)} />
    </> : <Button secondary label={t('Programar fecha (opcional)')} disabled={busy || isDemo} onPress={() => setScheduledOn(clubLocalDateTime(activeClub?.timezone ?? 'Europe/Madrid').date)} />}
    <Field label={t("Observaciones")} value={notes} onChangeText={setNotes} maxLength={1000} multiline editable={!busy} />
    <Body>{t("Solo los capitanes pueden ver estas observaciones.")}</Body>
    {message ? <Message error>{message}</Message> : null}
    <Button label={t("Guardar prueba")} disabled={busy || isDemo} onPress={() => { void save(); }} />
    {trial ? <>
      {dirty ? <Body>{t("Guarda los cambios de la prueba antes de convertirla en jugador de plantilla.")}</Body> : null}
      <Button secondary label={t("Convertir a jugador de plantilla")} disabled={busy || isDemo || dirty} onPress={() => {
        setCategory(''); setPromotionError(''); setPromoting(true);
      }} />
    </> : null}
    {trial ? <Button secondary label={t("Retirar de pruebas")} disabled={busy || isDemo} onPress={() => setConfirming(true)} /> : null}
    <ConfirmDialog visible={promoting} title={t("Convertir a jugador de plantilla")} description={t("Elige la posición de {{v0}} en la plantilla. Dejará de aparecer entre los jugadores en pruebas.", { v0: trial?.ea_id ?? '' })}
      confirmLabel={t("Incorporar a la plantilla")} busy={busy} disabled={!category || dirty} onCancel={() => setPromoting(false)} onConfirm={() => { void promote(); }}>
      <Options value={category} options={categories.map(value => ({ value, label: t(categoryLabels[value]) }))} onChange={setCategory} disabled={busy} />
      {promotionError ? <Message error>{promotionError}</Message> : null}
    </ConfirmDialog>
    <ConfirmDialog visible={confirming} title={t("Retirar prueba")} description={t("Dejará de aparecer en las nuevas convocatorias. Las anteriores conservarán sus datos.")} busy={busy} onCancel={() => setConfirming(false)} onConfirm={() => { void confirm(); }} />
  </Screen>;
}

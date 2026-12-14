import { t, useLanguage } from '@/features/i18n/runtime';
import { useCallback, useState } from 'react';
import { router } from 'expo-router';
import { Body, Button, Card, DemoNotice, Field, Heading, Message, Options, Screen } from '@/components/ui';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { useAuth } from '@/features/auth/auth-context';
import { useClub } from '@/features/clubs/club-context';
import { useFirstClubGuide } from '@/features/clubs/first-club-guide';
import { completeFirstClubGuideStep } from '@/features/clubs/first-club-guide-storage';
import { listClubAccounts } from '@/features/clubs/service';
import { createMyPlayer, createPlayer, getPlayer, linkPlayerAccount, listPlayers, readPlayerLinkedAccount, unlinkPlayerAccount, updatePlayer } from './service';
import { categories, categoryLabels } from './categories';
import type { RosterCategory } from './categories';
import { useResource } from '@/hooks/use-resource';
import { backendErrorMessage } from '@/lib/backend-result';
import { ClubIncidentModal } from '@/features/incidents/components';
import { PlayerActivityDialog } from './player-activity-dialog';

export type EditablePlayer = { id: string; eaId: string; nickname: string | null; jerseyNumber: number | null; category: RosterCategory; userId: string | null; accountLinkVersion: string | null; isActive: boolean };
type AccountLink = { userId: string; version: string | null };

export function PlayerEditor({ player = null, self = false, firstClubGuide = false }: { player?: EditablePlayer | null; self?: boolean; firstClubGuide?: boolean }) {
  useLanguage();
  const { session, isDemo } = useAuth();
  const { activeClub, currentMembership, refreshRoster, accountEaId, hasCurrentCallUp } = useClub();
  const clubId = activeClub?.id;
  const admin = currentMembership?.role === 'admin';
  const userId = session?.user.id;
  const guided = useFirstClubGuide(firstClubGuide && self && admin && !isDemo && userId && clubId
    ? { userId, clubId } : null, hasCurrentCallUp);
  const [eaId, setEaId] = useState(player?.eaId ?? '');
  const displayedEaId = self ? accountEaId ?? '' : eaId;
  const [jersey, setJersey] = useState(player?.jerseyNumber?.toString() ?? '');
  const [nickname, setNickname] = useState(player?.nickname ?? '');
  const [category, setCategory] = useState<RosterCategory>(player?.category ?? 'midfielders');
  const [linkedAccount, setLinkedAccount] = useState<AccountLink | null>(player?.userId ? { userId: player.userId, version: player.accountLinkVersion } : null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [pendingLink, setPendingLink] = useState<{ userId: string; username: string } | null>(null);
  const [pendingUnlink, setPendingUnlink] = useState<{ userId: string; version: string; username: string | null } | null>(null);
  const [deactivating, setDeactivating] = useState(false);
  const [addingIncident, setAddingIncident] = useState(false);
  const loadAccounts = useCallback(async () => {
    if (!clubId) return { members: [], players: [] };
    const [members, players] = await Promise.all([listClubAccounts(clubId), listPlayers(clubId, true)]);
    return { members, players };
  }, [clubId]);
  const accounts = useResource(`link-accounts:${session?.user.id}:${clubId}:${player?.id}`, loadAccounts, Boolean(session && clubId && player && !linkedAccount) && !isDemo);

  const playerId = player?.id;
  const linkVersion = linkedAccount?.version;
  const loadLinkedUsername = useCallback(async () =>
    clubId && playerId && linkVersion ? readPlayerLinkedAccount(clubId, playerId, linkVersion) : null,
  [clubId, playerId, linkVersion]);
  const linkedUsername = useResource(`linked-account:${session?.user.id}:${clubId}:${playerId}:${linkVersion}`, loadLinkedUsername,
    Boolean(admin && session && clubId && playerId && linkVersion && !isDemo));

  async function save() {
    if (!clubId || !admin || isDemo || busy) return;
    const trimmed = displayedEaId.trim();
    if (!trimmed || trimmed.length > 64) return setMessage(t("El EA ID debe tener entre 1 y 64 caracteres."));
    if (nickname.trim().length > 24) return setMessage('El apodo no puede superar 24 caracteres.');
    if (jersey.trim() && (!/^[0-9]{1,2}$/.test(jersey.trim()) || Number(jersey) < 1 || Number(jersey) > 99)) return setMessage(t("El dorsal debe estar entre 1 y 99 o quedar vacío."));
    setBusy(true);
    setMessage('');
    try {
      let markedGuide = false;
      if (self) {
        const saved = await createMyPlayer(clubId, category, jersey.trim() ? Number(jersey) : undefined, nickname.trim() || undefined);
        if (firstClubGuide && userId && saved.user_id === userId && saved.club_id === clubId && saved.is_active) {
          markedGuide = await completeFirstClubGuideStep(userId, clubId, 'profile').catch(() => false);
        }
      }
      else if (player) await updatePlayer(player.id, { ea_id: trimmed, nickname: nickname.trim() || null, jersey_number: jersey.trim() ? Number(jersey) : null, category });
      else await createPlayer(clubId, { eaId: trimmed, ...(nickname.trim() ? { nickname: nickname.trim() } : {}), ...(jersey.trim() ? { jerseyNumber: Number(jersey) } : {}), category });
      refreshRoster();
      if (markedGuide) router.dismissTo('/home');
      else router.replace(player && !player.isActive ? '/inactive-players' : '/roster');
    } catch (error) { setMessage(typeof error === 'object' && error !== null && 'code' in error && (error.code === 'P0041' || error.code === '23505') ? t('Ya hay un jugador activo con ese ID de EA o una cuenta vinculada en uso. Revisa la plantilla.') : backendErrorMessage(error)); }
    finally { setBusy(false); }
  }
  async function link() {
    if (!player || !admin || !pendingLink || isDemo || busy) return;
    setBusy(true);
    setMessage('');
    try {
      const result = await linkPlayerAccount(player.id, pendingLink.userId);
      setLinkedAccount(result.user_id ? { userId: result.user_id, version: result.account_link_version } : null);
      setMessage(t("Cuenta vinculada. Se conserva la ficha, su dorsal, posición y EA ID."));
      refreshRoster();
    } catch (error) { setMessage(backendErrorMessage(error)); accounts.reload(); }
    finally { setBusy(false); setPendingLink(null); }
  }
  async function unlink() {
    if (!player || !clubId || !admin || !pendingUnlink || isDemo || busy || dirty) return;
    setBusy(true);
    setMessage('');
    try {
      await unlinkPlayerAccount(clubId, player.id, pendingUnlink.userId, pendingUnlink.version);
      setLinkedAccount(null);
      accounts.reload();
      refreshRoster();
      setMessage(t('Cuenta desvinculada. La ficha y su historial se conservan.'));
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P0059') {
        try {
          const current = await getPlayer(clubId, player.id);
          setLinkedAccount(current.user_id ? { userId: current.user_id, version: current.account_link_version } : null);
          accounts.reload();
          refreshRoster();
          setMessage(t('La vinculación cambió. Comprueba la ficha antes de volver a intentarlo.'));
        } catch {
          setMessage(t('La vinculación cambió. Vuelve a abrir la ficha antes de intentarlo.'));
        }
      } else setMessage(backendErrorMessage(error));
    } finally {
      setBusy(false);
      setPendingUnlink(null);
    }
  }
  const dirty = Boolean(player && (eaId.trim() !== player.eaId || nickname.trim() !== (player.nickname ?? '') || jersey.trim() !== (player.jerseyNumber?.toString() ?? '') || category !== player.category));
  const freeAccounts = accounts.data?.members.filter((member) => !accounts.data?.players.some((existing) => existing.user_id === member.user_id)) ?? [];
  return <Screen>
    <Heading title={self ? t('Crear mi ficha') : player ? t("Editar ficha") : t("Añadir jugador")} subtitle={activeClub?.name ?? ''}
      action={guided.step === 'profile' ? <Button secondary label={t('Saltar guía')} disabled={busy} onPress={guided.skip} /> : undefined} />
    {isDemo ? <DemoNotice /> : null}
    <Field label={t("ID de EA Sports FC")} value={displayedEaId} onChangeText={setEaId} maxLength={64} autoCapitalize="none" editable={!busy && !self} />
    <Field label="Apodo para alineaciones (opcional)" value={nickname} onChangeText={setNickname} maxLength={24} editable={!busy} />
    <Field label={t("Dorsal (opcional)")} value={jersey} onChangeText={setJersey} maxLength={2} keyboardType="number-pad" editable={!busy} />
    <Body>{t("Categoría principal · {{v0}}", { v0: t(categoryLabels[category]) })}</Body>
    <Options value={category} options={categories.map((value) => ({ value, label: t(categoryLabels[value]) }))} onChange={setCategory} disabled={busy} />
    {player && !player.isActive ? <Message>{t("Jugador inactivo · no se incluye en nuevas convocatorias.")}</Message> : null}
    <Body>{self ? t('La ficha quedará vinculada a tu cuenta para participar y votar en las convocatorias.') : linkedAccount ? t("Registrado · cuenta vinculada") : t("Sin registrar · la ficha es independiente de una cuenta")}</Body>
    {message ? <Message>{message}</Message> : null}
    <Button label={busy ? t("Guardando…") : self ? t('Crear mi ficha') : t("Guardar jugador")} disabled={busy || isDemo || !admin || (self && !accountEaId)} onPress={() => { void save(); }} />
    {player && admin ? <>
      {session && clubId && !isDemo ? <Button secondary label={t('Registrar incidencia')} disabled={busy} onPress={() => setAddingIncident(true)} /> : null}
      {addingIncident && session && clubId && !isDemo ? <ClubIncidentModal clubId={clubId} playerId={player.id}
        close={() => setAddingIncident(false)} saved={() => {
          setAddingIncident(false); setMessage(t('Incidencia registrada. La marca estará vigente durante una semana.'));
        }} /> : null}
      {dirty ? <Body>{t("Guarda los cambios de ficha antes de quitar o reincorporar al jugador.")}</Body> : null}
      <Button secondary label={player.isActive ? t("Quitar de la plantilla") : t("Reincorporar a la plantilla")} disabled={busy || isDemo || dirty} onPress={() => setDeactivating(true)} />
      {linkedAccount ? <Card title={t('Cuenta vinculada')}>
        <Body>{linkedUsername.isLoading ? t('Cargando…') : linkedUsername.data
          ? t('ID de la cuenta vinculada: {{v0}}', { v0: linkedUsername.data })
          : t('No se pudo mostrar el ID de la cuenta vinculada.')}</Body>
        {linkVersion && !linkedUsername.isLoading && !linkedUsername.data
          ? <Button secondary label={t('Reintentar')} disabled={busy} onPress={linkedUsername.reload} /> : null}
        <Body>{t('Puedes desvincular la cuenta sin eliminarla ni quitar al miembro del club.')}</Body>
        {dirty ? <Body>{t('Guarda los cambios de ficha antes de desvincular la cuenta.')}</Body> : null}
        <Button secondary label={t('Desvincular cuenta')} disabled={busy || isDemo || dirty || !linkedAccount.version || linkedUsername.isLoading} onPress={() => {
          if (linkedAccount.version) setPendingUnlink({ userId: linkedAccount.userId, version: linkedAccount.version, username: linkedUsername.data });
        }} />
      </Card> : <Card title={t("Vincular con una cuenta")}>
        <Body>{t("Elige un miembro activo del club que todavía no tenga una ficha vinculada. No se creará otro jugador.")}</Body>
        {dirty ? <Body>{t("Guarda los cambios de ficha antes de vincular la cuenta.")}</Body> : null}
        {accounts.isLoading ? <Body>{t("Cargando miembros…")}</Body> : null}
        {accounts.error ? <><Message error>{accounts.error}</Message><Button secondary label={t("Reintentar")} onPress={accounts.reload} /></> : null}
        {freeAccounts.map((member) => <Button secondary key={member.id} disabled={busy || isDemo || dirty}
          label={t("Vincular con {{v0}}", { v0: member.profiles?.username ?? t("miembro del club") })} onPress={() => setPendingLink({ userId: member.user_id, username: member.profiles?.username ?? t("miembro del club") })} />)}
        {!isDemo && accounts.data && freeAccounts.length === 0 ? <Body>{t("No hay miembros activos sin ficha. Aprueba su incorporación antes de vincularlos.")}</Body> : null}
      </Card>}
    </> : null}
    <ConfirmDialog visible={Boolean(pendingLink)} title={t("Vincular esta ficha")} description={t("{{v0}} se vinculará con {{v1}}. Esta cuenta será la titular de la ficha.", { v0: eaId, v1: pendingLink?.username ?? '' })}
      confirmLabel={t("Vincular cuenta")} busy={busy} onCancel={() => setPendingLink(null)} onConfirm={() => { void link(); }} />
    <ConfirmDialog visible={Boolean(pendingUnlink)} title={t('¿Desvincular la cuenta?')} description={[pendingUnlink?.username ? t('ID de la cuenta vinculada: {{v0}}', { v0: pendingUnlink.username }) : '', t('Se desvinculará la cuenta de {{v0}} y se borrarán sus votos de las convocatorias que aún no han terminado, salvo las canceladas. La ficha, el historial, la cuenta y la pertenencia al club se conservan.', { v0: player?.eaId ?? '' })].filter(Boolean).join('\n\n')}
      confirmLabel={t('Desvincular cuenta')} busy={busy} onCancel={() => setPendingUnlink(null)} onConfirm={() => { void unlink(); }} />
    {deactivating && player && admin ? <PlayerActivityDialog key={`${session?.user.id}:${clubId}:${player.id}`} player={player}
      onCancel={() => setDeactivating(false)} onSuccess={() => {
        setDeactivating(false);
        router.replace({ pathname: player.isActive ? '/roster' : '/inactive-players', params: { activity: player.isActive ? 'removed' : 'restored' } });
      }} /> : null}
  </Screen>;
}

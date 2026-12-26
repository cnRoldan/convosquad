import { t, useLanguage } from '@/features/i18n/runtime';
import { useCallback, useRef, useState } from 'react';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { Body, Button, Card, Field, Heading, Message, Options, Screen } from '@/components/ui';
import { IconButton } from '@/components/icon-button';
import { PlayerCard } from '@/features/players/player-card';
import { PlayerActivityDialog } from '@/features/players/player-activity-dialog';
import { useClub } from '@/features/clubs/club-context';
import { useAuth } from '@/features/auth/auth-context';
import { listPlayers, reorderPlayers } from '@/features/players/service';
import { categories, categoryLabels, compareRoster, moveItem } from '@/features/players/categories';
import type { RosterCategory } from '@/features/players/categories';
import { TrialSection } from '@/features/trials/trial-section';
import { useResource } from '@/hooks/use-resource';
import { backendErrorMessage } from '@/lib/backend-result';
import { MyPlayerNotice } from '@/features/players/my-player-notice';
import { listRosterNotificationStatus } from '@/features/notifications/roster-status';
import { RosterNotificationBadge } from '@/features/notifications/roster-status-badge';
import { RosterHelpers } from '@/features/lineups/roster-helpers';
import { useProfileAvatars } from '@/features/avatars/use-profile-avatars';
import { FirstClubCoachMark, useFirstClubGuide } from '@/features/clubs/first-club-guide';
export default function RosterScreen() {
  useLanguage();
  const { activeClub, currentMembership, roster, rosterVersion, rosterLoading, notice, refreshRoster, hasCurrentCallUp } = useClub();
  const { session, isDemo } = useAuth();
  const clubId = activeClub?.id; const admin = currentMembership?.role === 'admin';
  const [filter, setFilter] = useState<'all' | 'registered' | 'unregistered'>('all');
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState('');
  const { activity, guide } = useLocalSearchParams<{ activity?: string; guide?: string }>();
  const rosterGuide = useFirstClubGuide(guide === 'first-club' && admin && !isDemo && session && clubId
    ? { userId: session.user.id, clubId } : null, hasCurrentCallUp);
  const guideTarget = useRef<View>(null);
  const [guideTargetLayout, setGuideTargetLayout] = useState(0);
  const measureGuideTarget = useCallback(() => setGuideTargetLayout(value => value + 1), []);
  const [pendingRemoval, setPendingRemoval] = useState<{ id: string; eaId: string; isActive: boolean; scope: string } | null>(null);
  const [removed, setRemoved] = useState(false);
  const scope = `${session?.user.id}:${clubId}:${isDemo}`;
  const [busy, setBusy] = useState(false); const [message, setMessage] = useState('');
  const load = useCallback(() => clubId ? listPlayers(clubId) : Promise.resolve([]), [clubId]);
  const result = useResource(`players:${session?.user.id}:${clubId}:${admin}:${rosterVersion}`, load, Boolean(session && clubId) && !isDemo);
  const avatarRows = useProfileAvatars(isDemo ? undefined : session?.user.id, clubId ?? '', result.data?.filter(player => player.is_active).map(player => player.user_id) ?? []);
  const loadNotifications = useCallback(() => clubId ? listRosterNotificationStatus(clubId) : Promise.resolve([]), [clubId]);
  const notifications = useResource(`roster-notifications:${session?.user.id}:${clubId}:${admin}:${rosterVersion}`, loadNotifications, Boolean(session && clubId && admin) && !isDemo);
  const reloadNotifications = notifications.reload;
  useFocusEffect(useCallback(() => { if (admin && !isDemo) reloadNotifications(); }, [admin, isDemo, reloadNotifications]));
  const players = (isDemo ? roster.map(player => ({ ...player, isActive: true })) : result.data?.map(player => ({
    id: player.id, eaId: player.ea_id, displayName: player.ea_id, jerseyNumber: player.jersey_number,
    category: player.category, sortOrder: player.sort_order, userId: player.user_id, isActive: player.is_active, nickname: player.nickname,
  })) ?? []).sort(compareRoster);
  const normalizedSearch = search.trim().toLocaleLowerCase();
  const displayed = players.filter(player => player.isActive
    && (filter === 'all' || (filter === 'registered' ? Boolean(player.userId) : !player.userId))
    && (!normalizedSearch || [player.eaId, player.nickname, player.jerseyNumber?.toString()].some(value => value?.toLocaleLowerCase().includes(normalizedSearch))));
  async function move(category: RosterCategory, id: string, direction: -1 | 1) {
    if (!clubId || !admin || filter !== 'all' || isDemo || busy) return;
    const ids = moveItem(players.filter(player => player.category === category && player.isActive).map(player => player.id), id, direction); if (!ids) return;
    setBusy(true); setMessage('');
    try { await reorderPlayers(clubId, category, ids); refreshRoster(); }
    catch (error) { setMessage(backendErrorMessage(error)); result.reload(); }
    finally { setBusy(false); }
  }
  function refresh() { result.reload(); notifications.reload(); avatarRows.reload(); refreshRoster(); }
  return <Screen onRefresh={!isDemo && clubId ? refresh : undefined} refreshing={result.isLoading || rosterLoading}>
    <Heading title={t("La plantilla")} subtitle={activeClub?.name ?? t("Tu club")} />
    <MyPlayerNotice />
    {notice ? <Message>{notice}</Message> : null}
    {activity === 'removed' || removed ? <Message>{t("Jugador quitado de la plantilla. Su cuenta y convocatorias anteriores se conservan.")}</Message> : null}
    {message ? <Message error>{message}</Message> : null}
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <View style={{ flex: 1 }}><Options value={filter} onChange={setFilter} options={[{ value: 'all', label: t("Todos") }, { value: 'registered', label: t("Registrados") }, { value: 'unregistered', label: t("Sin registrar") }]} /></View>
      <IconButton icon="search" label="Buscar jugadores" onPress={() => setSearchOpen(open => !open)} variant={searchOpen ? 'plain' : 'outlined'} />
    </View>
    {searchOpen ? <Field label="Buscar jugador" value={search} onChangeText={setSearch} placeholder="Dorsal, apodo o EA ID" autoFocus /> : null}
    {admin ? <>
      <Button secondary label={t("Jugadores inactivos")} onPress={() => router.push('/inactive-players')} />
      <View ref={guideTarget} collapsable={false} onLayout={rosterGuide.step === 'roster' ? measureGuideTarget : undefined}>
        <Button label={t("Añadir jugador")} onPress={() => router.push('/players/new')} />
      </View>
      {rosterGuide.step === 'roster' ? <FirstClubCoachMark step="roster" target={guideTarget} targetLayout={guideTargetLayout}
        actionLabel={t('Terminar guía')} body={t('Usa Añadir jugador para crear fichas o el lápiz para editarlas. Puedes recuperar fichas desde Jugadores inactivos.')}
        onFollow={rosterGuide.finish} onSkip={rosterGuide.skip} /> : null}
      <Button secondary label={t("Importar desde WhatsApp")} onPress={() => router.push('/roster-import')} />
      {filter !== 'all' ? <Body>{t("Para ordenar, muestra todos los jugadores activos.")}</Body> : null}
    </> : null}
    {result.isLoading ? <Body>{t("Cargando plantilla…")}</Body> : null}
    {result.error ? <><Message error>{result.error}</Message><Button secondary label={t("Reintentar")} onPress={result.reload} /></> : null}
    {categories.map(category => {
      const group = displayed.filter(player => player.category === category);
      return <Card key={category} title={t(categoryLabels[category])}>
        {category === 'backups' ? <Body>{t("Miembros habituales de la plantilla. Su categoría no determina su respuesta a una convocatoria.")}</Body> : null}
        {group.map((player, index) => <PlayerCard key={`${scope}:${player.id}`} player={player} avatar={player.userId ? avatarRows.data?.[player.userId] : undefined}
          notificationBadge={admin && !isDemo ? <RosterNotificationBadge key={`${scope}:${player.id}`} name={player.eaId} value={notifications.data?.find(value => value.player_id === player.id)} /> : undefined}
          {...(admin ? { actions: {
            first: index === 0, last: index === group.length - 1,
            disabled: busy || result.isLoading,
            orderingDisabled: isDemo || filter !== 'all',
            move: (direction: -1 | 1) => { void move(category, player.id, direction); },
            edit: () => router.push({ pathname: '/players/[id]', params: { id: player.id } }),
            remove: () => setPendingRemoval({ id: player.id, eaId: player.eaId, isActive: true, scope }),
          } } : {})} />)}
        {!group.length && !result.isLoading && !result.error ? <Body>{t("Sin jugadores con este filtro.")}</Body> : null}
      </Card>;
    })}
    {pendingRemoval && pendingRemoval.scope === scope && admin ? <PlayerActivityDialog key={`${scope}:${pendingRemoval.id}`} player={pendingRemoval}
      onCancel={() => setPendingRemoval(null)} onSuccess={() => { setPendingRemoval(null); setRemoved(true); }} /> : null}
    <TrialSection />
    {!isDemo && clubId ? <RosterHelpers clubId={clubId} version={rosterVersion} /> : null}
    {!isDemo ? <Button secondary label={t("Actualizar plantilla")} disabled={result.isLoading} onPress={refresh} /> : <Body>{t("Datos simulados · los cambios de la demo no se guardan.")}</Body>}
  </Screen>;
}

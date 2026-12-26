type RosterIdentity = { id: string; clubId: string; eaId: string; userId: string | null };
type EaIdentity = { player_id: string; name: string | null };

const normalizedEaId = (name: string | null) => {
  const value = name?.trim().toLowerCase() ?? '';
  return /^[\s\p{Pd}\u2212]*$/u.test(value) ? '' : value;
};

/** EA's numeric player IDs are not local roster IDs. Only use an exact, unique
 * EA-name match to an active, linked roster entry in the selected club. */
export function rankingAvatarAccounts(clubId: string | undefined, activeRoster: readonly RosterIdentity[],
  eaPlayers: readonly EaIdentity[], localPlayerIds: readonly string[]) {
  const rosterByName = new Map<string, RosterIdentity[]>();
  const local = new Map<string, string>();
  const localIds = new Set(localPlayerIds);
  for (const player of activeRoster) {
    if (!clubId || player.clubId !== clubId) continue;
    const name = normalizedEaId(player.eaId);
    if (name) rosterByName.set(name, [...(rosterByName.get(name) ?? []), player]);
    if (player.userId && localIds.has(player.id)) local.set(player.id, player.userId);
  }
  const namesByEaId = new Map<string, Set<string>>();
  const idsByName = new Map<string, Set<string>>();
  for (const player of eaPlayers) {
    const name = normalizedEaId(player.name);
    if (!name || !player.player_id) continue;
    const names = namesByEaId.get(player.player_id) ?? new Set<string>();
    names.add(name); namesByEaId.set(player.player_id, names);
    const ids = idsByName.get(name) ?? new Set<string>();
    ids.add(player.player_id); idsByName.set(name, ids);
  }
  const ea = new Map<string, string>();
  for (const [id, names] of namesByEaId) {
    if (names.size !== 1) continue;
    const name = names.values().next().value;
    if (!name || idsByName.get(name)?.size !== 1) continue;
    const candidates = rosterByName.get(name);
    if (candidates?.length === 1 && candidates[0]?.userId) ea.set(id, candidates[0].userId);
  }
  return { ea, local, userIds: [...new Set([...ea.values(), ...local.values()])].sort() };
}

type GoalkeeperSample = { saves: number | null; keeper_matches: number };

// Use the recorded keeper appearances as the denominator, not all matches
// played in other positions. Missing observations must never rank as zero.
export function savesPerMatch(keeper: GoalkeeperSample): number | null {
  const {saves, keeper_matches: matches} = keeper;
  return typeof saves === 'number' && Number.isSafeInteger(saves) && saves >= 0
    && Number.isSafeInteger(matches) && matches > 0 ? saves / matches : null;
}

export function rankGoalkeepers<T extends GoalkeeperSample>(keepers: readonly T[]) {
  return keepers.map(keeper => ({...keeper, savesPerMatch: savesPerMatch(keeper)})).sort((a,b) => {
    if (a.savesPerMatch === null) return b.savesPerMatch === null ? 0 : 1;
    if (b.savesPerMatch === null) return -1;
    return b.savesPerMatch - a.savesPerMatch || b.keeper_matches - a.keeper_matches;
  });
}

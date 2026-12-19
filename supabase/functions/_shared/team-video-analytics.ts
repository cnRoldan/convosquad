/** Shared evidence for team dashboards, analyst queries and chronicle context. */
export type VideoStage = 'half_time' | 'full_time';
export type VideoMatchType = 'friendlyMatch' | 'leagueMatch' | 'playoffMatch';
export type VideoMetric = { team: number; opponent: number; second: number; panel: string };
export type VideoGame = {
  match_row_id: string;
  played_at: string;
  match_type: VideoMatchType;
  stage: VideoStage;
  source_id: string;
  metrics: Record<string, VideoMetric>;
};
type EvidenceScope = {
  stage: VideoStage; matchType: VideoMatchType; metrics: readonly string[];
  /** Complete eligible archive for this club and date range, if available.
   * Do not pass an inventory derived only from matches with video. */
  eligibleFixtureIds?: readonly string[];
};
type LinkedPoint = VideoMetric & { matchId: string; sourceId: string; playedAt: string };
const number = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const round2 = (n: number) => Math.round(n * 100) / 100;
export const teamVideoQuestions = {
  ocasiones: ['xg', 'shots_in_box', 'shots_on_target'],
  progresion: ['key_passes', 'line_breaking_passes', 'breaks_through', 'breaks_wide', 'breaks_over'],
  recuperacion: ['possession_recovery_seconds', 'interceptions', 'defensive_duels_won', 'aerial_duels_won'],
} as const;

/** Period/type are compulsory; each metric counts only fixtures with that metric. */
export function buildTeamVideoEvidence(
  games: readonly VideoGame[],
  scope: EvidenceScope,
) {
  const eligible = scope.eligibleFixtureIds === undefined ? null : new Set(scope.eligibleFixtureIds.filter(Boolean));
  const found = new Map<string, VideoGame>();
  const ambiguous = new Set<string>();
  for (const g of games) {
    if (!g.match_row_id || (eligible && !eligible.has(g.match_row_id)) || g.stage !== scope.stage || g.match_type !== scope.matchType ||
        !Number.isFinite(Date.parse(g.played_at))) continue;
    const previous = found.get(g.match_row_id);
    if (previous && previous !== g) ambiguous.add(g.match_row_id);
    found.set(g.match_row_id, g);
  }
  for (const id of ambiguous) found.delete(id);
  const scopeGames = [...found.values()].sort((a,b) =>
    Date.parse(b.played_at) - Date.parse(a.played_at) || a.match_row_id.localeCompare(b.match_row_id));

  const trends = [...new Set(scope.metrics)].flatMap(metric => {
    const points: LinkedPoint[] = scopeGames.flatMap(game => {
      const row = game.metrics[metric];
      if (!row || !number(row.team) || !number(row.opponent) || !number(row.second)) return [];
      return [{ ...row, matchId: game.match_row_id, sourceId: game.source_id, playedAt: game.played_at }];
    });
    if (!points.length) return [];
    const avg = (values: LinkedPoint[], side: 'team' | 'opponent') => values.length
      ? round2(values.reduce((sum,value)=>sum+value[side],0)/values.length) : null;
    // A previous fixture without this metric is skipped. Never treat missing as
    // 0, and do not call a comparison with one prior observation a trend.
    const [latest, ...history] = points;
    const teamBaseline = history.length >= 3 ? avg(history,'team') : null;
    return [{
      metric, sample: points.length, eligibleFixtures: eligible?.size ?? null,
      latest, points, baselineSample: history.length, teamBaseline,
      teamDelta: teamBaseline === null ? null : round2(latest.team-teamBaseline),
      opponentBaseline: history.length >= 3 ? avg(history,'opponent') : null,
    }];
  });
  return { stage:scope.stage, matchType:scope.matchType, fixtures:scopeGames.length, eligibleFixtures:eligible?.size ?? null, trends };
}

/** Match-only facts for the chronicle and match-specific questions. Historical
 * rows inform a separate baseline; they cannot supply a missing current metric. */
export function teamVideoAiFacts(
  games: readonly VideoGame[],
  scope: EvidenceScope & { targetMatchId: string },
) {
  const projection = {
    period: scope.stage, matchType: scope.matchType, matchId: scope.targetMatchId,
  };
  const target = games.filter(g => g.match_row_id === scope.targetMatchId &&
    g.stage === scope.stage && g.match_type === scope.matchType && Number.isFinite(Date.parse(g.played_at)));
  if (!scope.targetMatchId || target.length !== 1 ||
      (scope.eligibleFixtureIds !== undefined && !scope.eligibleFixtureIds.includes(scope.targetMatchId))) {
    return { ...projection, playedAt: null, metrics: [] };
  }
  const timestamp = Date.parse(target[0].played_at);
  const comparable = games.filter(g => g.match_row_id === scope.targetMatchId ||
    Date.parse(g.played_at) < timestamp);
  const evidence = buildTeamVideoEvidence(comparable, scope);
  return {
    ...projection, playedAt: target[0].played_at,
    metrics: evidence.trends.filter(t => t.latest.matchId === scope.targetMatchId).map(t => ({
      metric: t.metric, team: t.latest.team, opponent: t.latest.opponent,
      sourceSecond: t.latest.second, screen: t.latest.panel,
      baseline: {
        sample: t.baselineSample,
        team: t.teamBaseline, opponent: t.opponentBaseline, teamDelta: t.teamDelta,
      },
    })),
  };
}

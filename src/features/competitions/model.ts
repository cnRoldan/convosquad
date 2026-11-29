export type Standing = { rank: number; name: string; slug: string; logoUrl?: string | null; played: number; wins: number; draws: number; losses: number; goalsFor: number; goalsAgainst: number; points: number };
export type Fixture = { id: number; date: string; status: string; round: number | null; season: number | null; home: string; away: string; homeSlug: string; awaySlug: string; homeLogoUrl?: string | null; awayLogoUrl?: string | null; homeScore: number | null; awayScore: number | null; leagueSlug: string | null; league: string | null; community: string | null; tournament: string | null };
export type Competition = { key: string; slug: string; name: string; community: string; season: number | null; table: Standing[]; tableError: boolean };
export type CompetitionData = { team: { id: number; name: string; slug: string; eaId: number | null; logoUrl?: string | null }; matches: Fixture[]; competitions: Competition[]; fetchedAt: string; limited: boolean };
export type Period = 'today' | 'week' | 'all';
export function fixturesForPeriod(matches: Fixture[], period: Period, now = new Date()): Fixture[] {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(start); end.setDate(end.getDate() + (period === 'week' ? 7 : 1));
  return matches.filter(match => period === 'all' || (new Date(match.date) >= start && new Date(match.date) < end))
    .sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
}

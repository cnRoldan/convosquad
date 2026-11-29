export type Standing = { rank: number; name: string; slug: string; logoUrl?: string | null; played: number; wins: number; draws: number; losses: number; goalsFor: number; goalsAgainst: number; points: number };
export type Fixture = { id: number; date: string; status: string; round: number | null; season: number | null; home: string; away: string; homeSlug: string; awaySlug: string; homeLogoUrl?: string | null; awayLogoUrl?: string | null; homeScore: number | null; awayScore: number | null; leagueSlug: string | null; league: string | null; community: string | null; tournament: string | null };
export type Competition = { key: string; slug: string; name: string; community: string; season: number | null; table: Standing[]; tableError: boolean };
export type CompetitionData = { team: { id: number; name: string; slug: string; eaId: number | null; logoUrl?: string | null }; matches: Fixture[]; competitions: Competition[]; fetchedAt: string; limited: boolean };
export type Period = 'today' | 'week' | 'all';
export function validFixtureTimeZone(timeZone: string | undefined) {
  if (!timeZone) return undefined;
  try { new Intl.DateTimeFormat('en', { timeZone }); return timeZone; }
  catch { return undefined; }
}
export function fixturesForPeriod(matches: Fixture[], period: Period, now = new Date(), timeZone?: string): Fixture[] {
  const sorted = (fixtures: Fixture[]) => fixtures.sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  if (period === 'all') return sorted([...matches]);
  const calendar = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  // Encode calendar days as UTC labels for arithmetic, not as kickoff instants.
  const day = (instant: Date) => {
    const parts = Object.fromEntries(calendar.formatToParts(instant).map(part => [part.type, part.value]));
    return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day));
  };
  const start = day(now);
  const end = start + (period === 'week' ? 7 : 1) * 86_400_000;
  return sorted(matches.filter(match => {
    const instant = new Date(match.date);
    if (!Number.isFinite(instant.getTime())) return false;
    const matchDay = day(instant);
    return matchDay >= start && matchDay < end;
  }));
}

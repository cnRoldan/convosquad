export type Standing = { rank: number; name: string; slug: string; logoUrl?: string | null; played: number; wins: number; draws: number; losses: number; goalsFor: number; goalsAgainst: number; points: number };
export type Fixture = { id: number; date: string; status: string; round: number | null; season: number | null; home: string; away: string; homeSlug: string; awaySlug: string; homeLogoUrl?: string | null; awayLogoUrl?: string | null; homeScore: number | null; awayScore: number | null; leagueSlug: string | null; league: string | null; community: string | null; tournament: string | null };
export type Competition = { key: string; slug: string; name: string; community: string; season: number | null; table: Standing[]; tableError: boolean };
export type CompetitionData = { team: { id: number; name: string; slug: string; eaId: number | null; logoUrl?: string | null }; matches: Fixture[]; competitions: Competition[]; fetchedAt: string; limited: boolean };
export type Period = 'today' | 'next' | 'week' | 'all';
const dayMs = 86_400_000;
const kickoff = (fixture: Fixture) => Date.parse(fixture.date);
function fixturesByKickoff(a: Fixture, b: Fixture) { return kickoff(a) - kickoff(b); }

export function validFixtureTimeZone(timeZone: string | undefined) {
  if (!timeZone) return undefined;
  try { new Intl.DateTimeFormat('en', { timeZone }); return timeZone; }
  catch { return undefined; }
}

export function fixtureRound(fixture: Fixture) {
  return typeof fixture.round === 'number' && Number.isSafeInteger(fixture.round) && fixture.round > 0 ? fixture.round : null;
}

export function fixturesForPeriod(matches: Fixture[], period: Period, now = new Date(), timeZone?: string): Fixture[] {
  const valid = matches.filter(match => Number.isFinite(kickoff(match)));
  if (period === 'all') return valid.sort((a,b) =>
    (fixtureRound(a) ?? Number.MAX_SAFE_INTEGER) - (fixtureRound(b) ?? Number.MAX_SAFE_INTEGER) || fixturesByKickoff(a,b));
  const calendar = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  // UTC values here represent calendar labels; this keeps date arithmetic independent of DST.
  const day = (instant: Date) => {
    const parts = Object.fromEntries(calendar.formatToParts(instant).map(part => [part.type, part.value]));
    return Date.UTC(Number(parts.year),Number(parts.month)-1,Number(parts.day));
  };
  const today = day(now);
  const dated = valid.map(match => ({match,day:day(new Date(match.date))}));
  let first = today, end = today + dayMs;
  if (period === 'next') {
    const future = dated.filter(entry => entry.day > today && entry.match.status === 'scheduled');
    if (!future.length) return [];
    first = Math.min(...future.map(entry => entry.day)); end = first + dayMs;
    return future.filter(entry => entry.day === first).map(entry => entry.match).sort(fixturesByKickoff);
  }
  if (period === 'week') {
    const weekday = (new Date(today).getUTCDay() + 6) % 7;
    first = today + (7 - weekday) * dayMs; end = first + 7 * dayMs;
  }
  return dated.filter(entry => entry.day >= first && entry.day < end).map(entry => entry.match).sort(fixturesByKickoff);
}

export function calendarGroups(matches: Fixture[]) {
  const groups = new Map<number | null,Fixture[]>();
  for (const fixture of fixturesForPeriod(matches,'all')) {
    const round = fixtureRound(fixture);
    const group = groups.get(round);
    if (group) group.push(fixture);
    else groups.set(round,[fixture]);
  }
  return [...groups].map(([round,fixtures])=>({round,fixtures}));
}

export function isRelayTournament(name: string) { return /\brel[aá]mpagos?\b/i.test(name); }

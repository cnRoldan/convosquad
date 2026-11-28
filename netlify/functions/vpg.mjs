const ROOT = 'https://api.virtualprogaming.com/public/';
const cache = new Map();
const slugPattern = /^[a-zA-Z0-9_-]{1,100}$/;

export async function loadVpg(slug, fetcher = fetch) {
  if (!slugPattern.test(slug)) throw new Error('INVALID_TEAM');
  async function get(path) {
    const response = await fetcher(ROOT + path, { signal: AbortSignal.timeout(12000), headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(response.status === 404 ? 'NOT_FOUND' : 'VPG_UNAVAILABLE');
    return response.json();
  }
  const [team, scheduled, completed] = await Promise.all([
    get(`teams/${slug}/`),
    get(`teams/${slug}/matches/?match_status=scheduled&limit=50&offset=0`),
    get(`teams/${slug}/matches/?match_status=complete&limit=50&offset=0`),
  ]);
  if (!Number.isSafeInteger(team.id) || typeof team.name !== 'string' || !Array.isArray(scheduled.data) || !Array.isArray(completed.data)) throw new Error('VPG_UNAVAILABLE');
  const matches = [...new Map([...scheduled.data, ...completed.data].filter(m =>
    Number.isSafeInteger(m.id) && (m.home_id === team.id || m.away_id === team.id) && Number.isFinite(Date.parse(m.datetime))
  ).map(m => [m.id, m])).values()].map(m => ({
    id: m.id, date: m.datetime, status: m.status, round: m.match_day, season: m.season,
    home: m.home_name, away: m.away_name, homeSlug: m.home_slug, awaySlug: m.away_slug,
    homeScore: m.status === 'complete' ? m.home_score : null, awayScore: m.status === 'complete' ? m.away_score : null,
    leagueSlug: m.league_slug, league: m.league_name, community: m.community_name,
    tournament: m.tournament_name,
  }));
  const leagues = [...new Map(matches.filter(m => slugPattern.test(m.leagueSlug ?? '')).map(m =>
    [`${m.leagueSlug}:${m.season}`, { key: `${m.leagueSlug}:${m.season}`, slug: m.leagueSlug, name: m.league, community: m.community, season: m.season }]
  )).values()];
  const competitions = await Promise.all(leagues.slice(0, 8).map(async league => {
    try {
      const season = league.season == null ? '' : `?season=${encodeURIComponent(league.season)}`;
      const table = await get(`leagues/${league.slug}/table/${season}`);
      if (!Array.isArray(table)) throw new Error('VPG_UNAVAILABLE');
      return { ...league, table: table.map((row, index) => ({
        rank: index + 1, name: String(row.team_name), slug: row.team_slug,
        played: row.played, wins: row.wins, draws: row.draws, losses: row.losses,
        goalsFor: row.score_for, goalsAgainst: row.score_against, points: row.points,
      })), tableError: false };
    } catch { return { ...league, table: [], tableError: true }; }
  }));
  return { team: { id: team.id, name: team.name, slug, eaId: team.ea_club_id ?? null }, matches, competitions,
    fetchedAt: new Date().toISOString(), limited: scheduled.data.length >= 50 || completed.data.length >= 50 || leagues.length > 8 };
}

export default async function handler(request) {
  if (request.method !== 'GET') return Response.json({ error: 'METHOD_NOT_ALLOWED' }, { status: 405 });
  const slug = new URL(request.url).searchParams.get('team') ?? '';
  if (!slugPattern.test(slug)) return Response.json({ error: 'INVALID_TEAM' }, { status: 400 });
  try {
    let entry = cache.get(slug);
    if (!entry || Date.now() - entry.time > 120000) {
      entry = { time: Date.now(), data: await loadVpg(slug) };
      if (cache.size >= 40) cache.delete(cache.keys().next().value);
      cache.set(slug, entry);
    }
    return Response.json(entry.data, { headers: { 'Cache-Control': 'public, max-age=30, s-maxage=120' } });
  } catch (error) {
    const notFound = error.message === 'NOT_FOUND';
    return Response.json({ error: notFound ? 'NOT_FOUND' : 'VPG_UNAVAILABLE' }, { status: notFound ? 404 : 502, headers: { 'Cache-Control': 'no-store' } });
  }
}

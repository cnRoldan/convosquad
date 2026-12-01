import { vpgLogoUrl } from '../../src/features/competitions/vpg-logo.mjs';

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
  const teamLogo = vpgLogoUrl(team.logo_id);
  const sourceMatches = [...scheduled.data, ...completed.data].filter(m =>
    Number.isSafeInteger(m.id) && (m.home_id === team.id || m.away_id === team.id) && Number.isFinite(Date.parse(m.datetime)));
  const matches = [...new Map(sourceMatches.map(m => [m.id, m])).values()].map(m => ({
    id: m.id, date: m.datetime, status: m.status, round: m.match_day, season: m.season,
    home: m.home_name, away: m.away_name, homeSlug: m.home_slug, awaySlug: m.away_slug,
    homeLogoUrl: vpgLogoUrl(m.home_logo) ?? (m.home_id === team.id ? teamLogo : null),
    awayLogoUrl: vpgLogoUrl(m.away_logo) ?? (m.away_id === team.id ? teamLogo : null),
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
        rank: index + 1, name: String(row.team_name), slug: row.team_slug, logoUrl: vpgLogoUrl(row.team_logo),
        played: row.played, wins: row.wins, draws: row.draws, losses: row.losses,
        goalsFor: row.score_for, goalsAgainst: row.score_against, points: row.points,
      })), tableError: false };
    } catch { return { ...league, table: [], tableError: true }; }
  }));
  // Reuse verified logos across surfaces only for the same VPG team slug.
  // Some feeds may omit an ID that another feed provided, so do not request
  // every individual opponent or fail the schedule when an image is absent.
  const logos = new Map();
  function remember(teamSlug, logoUrl) {
    if (typeof teamSlug === 'string' && slugPattern.test(teamSlug) && logoUrl && !logos.has(teamSlug)) logos.set(teamSlug, logoUrl);
  }
  remember(slug, teamLogo);
  for (const competition of competitions) for (const row of competition.table) remember(row.slug, row.logoUrl);
  for (const match of matches) {
    remember(match.homeSlug, match.homeLogoUrl);
    remember(match.awaySlug, match.awayLogoUrl);
  }
  for (const match of sourceMatches) {
    remember(match.home_slug, vpgLogoUrl(match.home_logo));
    remember(match.away_slug, vpgLogoUrl(match.away_logo));
  }
  for (const match of matches) {
    match.homeLogoUrl ??= logos.get(match.homeSlug) ?? null;
    match.awayLogoUrl ??= logos.get(match.awaySlug) ?? null;
  }
  for (const competition of competitions) for (const row of competition.table) row.logoUrl ??= logos.get(row.slug) ?? null;
  return { team: { id: team.id, name: team.name, slug, eaId: team.ea_club_id ?? null, logoUrl: logos.get(slug) ?? null }, matches, competitions,
    fetchedAt: new Date().toISOString(), limited: scheduled.data.length >= 50 || completed.data.length >= 50 || leagues.length > 8 };
}

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

async function linkedPremiumClub(request, clubId, fetcher, { supabaseUrl, publishableKey }) {
  const authorization = request.headers.get('authorization');
  if (!authorization || !/^Bearer [^\s]+$/.test(authorization)) return { status: 401 };
  if (!supabaseUrl || !publishableKey) return { status: 503 };
  const origin = new URL(supabaseUrl);
  if (origin.protocol !== 'https:' || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) return { status: 503 };
  const rpc = name => fetcher(new URL(`/rest/v1/rpc/${name}`, origin), {
    method: 'POST', headers: { authorization, apikey: publishableKey, 'content-type': 'application/json' },
    body: JSON.stringify({ p_club_id: clubId }), signal: AbortSignal.timeout(6000), redirect: 'error',
  });
  const access = await rpc('read_club_premium');
  if (!access.ok) return { status: access.status === 401 ? 401 : access.status === 403 ? 403 : 503 };
  if (await access.json() !== true) return { status: 403 };
  const link = await rpc('read_club_ea_link');
  if (!link.ok) return { status: link.status === 401 ? 401 : link.status === 403 ? 403 : 503 };
  const data = await link.json();
  return typeof data?.ea_club_id === 'string' ? { eaId: data.ea_club_id } : { status: 404 };
}

export function makeVpgHandler({
  fetcher = fetch, loader = loadVpg, entries = cache,
  supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL, publishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
} = {}) {
  const headers = { 'Cache-Control': 'private, no-store' };
  const fail = (status, error) => Response.json({ error }, { status, headers });
  return async request => {
    if (request.method !== 'GET') return fail(405, 'METHOD_NOT_ALLOWED');
    const params = new URL(request.url).searchParams;
    const slug = params.get('team') ?? '';
    const clubId = params.get('club') ?? '';
    if (!slugPattern.test(slug) || !uuid.test(clubId)) return fail(400, 'INVALID_TEAM_OR_CLUB');
    let access;
    try { access = await linkedPremiumClub(request, clubId, fetcher, { supabaseUrl, publishableKey }); }
    catch { return fail(503, 'ACCESS_UNAVAILABLE'); }
    if (access.status) return fail(access.status, 'CLUB_ACCESS_REQUIRED');
    try {
      let entry = entries.get(slug);
      if (!entry || Date.now() - entry.time > 120000) {
        entry = { time: Date.now(), data: await loader(slug, fetcher) };
        if (entries.size >= 40) entries.delete(entries.keys().next().value);
        entries.set(slug, entry);
      }
      if (String(entry.data.team?.eaId ?? '') !== access.eaId) return fail(403, 'TEAM_OUTSIDE_CLUB');
      return Response.json(entry.data, { headers });
    } catch (error) {
      const notFound = error.message === 'NOT_FOUND';
      return fail(notFound ? 404 : 502, notFound ? 'NOT_FOUND' : 'VPG_UNAVAILABLE');
    }
  };
}
export default request => makeVpgHandler()(request);

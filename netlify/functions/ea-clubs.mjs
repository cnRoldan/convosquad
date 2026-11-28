const EA = 'https://proclubs.ea.com/api/fc/';
const VPG = 'https://api.virtualprogaming.com/public/';
const cache = new Map();
const validId = value => /^[1-9][0-9]{0,19}$/.test(String(value));
const validSlug = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value);
const normalized = value => String(value).normalize('NFKC').replace(/\s+/g, '').toLowerCase();
async function json(url, fetcher) {
  const response = await fetcher(url, { signal: AbortSignal.timeout(12000), headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error('SOURCE_UNAVAILABLE');
  return response.json();
}
export async function searchEaClubs(query, fetcher = fetch) {
  query = query.trim();
  if (query.length < 3 || query.length > 60 || /[\u0000-\u001f]/.test(query)) throw new Error('INVALID_QUERY');
  const rows = await json(`${EA}allTimeLeaderboard/search?platform=common-gen5&clubName=${encodeURIComponent(query)}`, fetcher);
  if (!Array.isArray(rows)) throw new Error('SOURCE_UNAVAILABLE');
  return { clubs: rows.filter(row => validId(row.clubId) && typeof (row.clubName ?? row.clubInfo?.name) === 'string').slice(0, 20).map(row => ({
    id: String(row.clubId), name: row.clubName ?? row.clubInfo.name, platform: 'common-gen5',
    stadium: row.clubInfo?.customKit?.stadName ?? null,
  })) };
}
export async function discoverVpg(eaId, fetcher = fetch) {
  if (!validId(eaId)) throw new Error('INVALID_ID');
  const info = await json(`${EA}clubs/info?platform=common-gen5&clubIds=${encodeURIComponent(eaId)}`, fetcher);
  const club = info[eaId];
  if (!club || typeof club.name !== 'string') throw new Error('NOT_FOUND');
  const ranked = await json(`${VPG}rankings/teams/?query=${encodeURIComponent(club.name)}&limit=20&offset=0`, fetcher);
  if (!Array.isArray(ranked.data)) throw new Error('SOURCE_UNAVAILABLE');
  const candidates = ranked.data.filter(team => validSlug(team.slug)).slice(0, 8);
  // A name match is only a search candidate. Confirm the EA identifier on the VPG team itself.
  const checks = await Promise.all(candidates.map(async candidate => {
    try {
      const team = await json(`${VPG}teams/${candidate.slug}/`, fetcher);
      return String(team.ea_club_id) === String(eaId) && normalized(team.ea_club_name) === normalized(club.name)
        ? { slug: candidate.slug, name: team.name, id: team.id } : null;
    } catch { return { unavailable: true }; }
  }));
  const teams = checks.filter(team => team && !team.unavailable);
  return { club: { id: String(eaId), name: club.name, platform: 'common-gen5' }, teams,
    incomplete: ranked.data.length >= 20 || candidates.length < ranked.data.length || checks.some(team => team?.unavailable) };
}
export default async function handler(request) {
  if (request.method !== 'GET') return Response.json({ error: 'METHOD_NOT_ALLOWED' }, { status: 405 });
  const params = new URL(request.url).searchParams;
  const id = params.get('id');
  const query = params.get('q') ?? '';
  if (id ? !validId(id) : query.trim().length < 3 || query.trim().length > 60 || /[\u0000-\u001f]/.test(query)) return Response.json({ error: 'INVALID_QUERY' }, { status: 400 });
  const key = id ? `id:${id}` : `query:${query.trim().toLowerCase()}`;
  try {
    let entry = cache.get(key);
    if (!entry || Date.now() - entry.time > 120000) {
      entry = { time: Date.now(), data: id ? await discoverVpg(id) : await searchEaClubs(query) };
      if (cache.size >= 50) cache.delete(cache.keys().next().value);
      cache.set(key, entry);
    }
    return Response.json(entry.data, { headers: { 'Cache-Control': 'public, max-age=30, s-maxage=120' } });
  } catch (error) {
    return Response.json({ error: error.message === 'NOT_FOUND' ? 'NOT_FOUND' : 'SOURCE_UNAVAILABLE' }, { status: error.message === 'NOT_FOUND' ? 404 : 502, headers: { 'Cache-Control': 'no-store' } });
  }
}

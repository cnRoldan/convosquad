const EA = 'https://proclubs.ea.com/api/fc/';
const VPG = 'https://api.virtualprogaming.com/public/';
const cache = new Map();
// EA's public JSON service resets requests made with default server user agents.
// A browser-compatible agent, verified against the request supplied from its website,
// is sufficient; device hints and authentication are not required.
const EA_HEADERS = {
  Accept: 'application/json', 'Content-Type': 'application/json', Referer: 'https://www.ea.com/',
  'User-Agent': 'Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36',
};
const validId = value => /^[1-9][0-9]{0,19}$/.test(String(value));
const validSlug = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value);
const normalized = value => String(value).normalize('NFKC').replace(/\s+/g, '').toLowerCase();
async function json(url, fetcher) {
  const response = await fetcher(url, { signal: AbortSignal.timeout(12000), headers: url.startsWith(EA) ? EA_HEADERS : { Accept: 'application/json' } });
  if (!response.ok) throw new Error('SOURCE_UNAVAILABLE');
  return response.json();
}
const nonNegativeInteger = value => value !== null && value !== undefined && /^[0-9]+$/.test(String(value)) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
// The URL and crest-selection rule are published by EA's Clubs frontend.
const CRESTS = 'https://eafc24.content.easports.com/fifa/fltOnlineAssets/24B23FDE-7835-41C2-87A2-F453DFDB2E82/2024/fcweb/crests/256x256/l';
export function eaClubMetadata(info) {
  const kit = info?.customKit;
  const crestId = kit?.selectedKitType === '1' && kit.crestAssetId ? kit.crestAssetId : info?.teamId;
  const regionNumber = Number(info?.regionId);
  // EA also encodes region identifiers as ASCII (e.g. 5457237 -> SEU).
  const code = Number.isInteger(regionNumber) && regionNumber > 0 && regionNumber <= 0xffffffff
    ? [24, 16, 8, 0].map(shift => String.fromCharCode((regionNumber >>> shift) & 255)).join('').replace(/^\x00+/, '') : '';
  return {
    crestUrl: validId(crestId) ? `${CRESTS}${crestId}.png` : null,
    regionCode: /^[A-Z0-9]{3,4}$/.test(code) ? code : null,
    regionId: Number.isInteger(regionNumber) && regionNumber > 0 ? String(info.regionId) : null,
  };
}
export async function searchEaClubs(query, fetcher = fetch) {
  query = query.trim();
  if (query.length < 3 || query.length > 60 || /[\u0000-\u001f]/.test(query)) throw new Error('INVALID_QUERY');
  try {
    const rows = await json(`${EA}allTimeLeaderboard/search?platform=common-gen5&clubName=${encodeURIComponent(query)}`, fetcher);
    if (!Array.isArray(rows)) throw new Error('SOURCE_UNAVAILABLE');
    return { source: 'ea', clubs: rows.filter(row => validId(row.clubId) && typeof (row.clubName ?? row.clubInfo?.name) === 'string').slice(0, 20).map(row => ({
      id: String(row.clubId), name: row.clubName ?? row.clubInfo.name, platform: 'common-gen5',
      stadium: row.clubInfo?.customKit?.stadName ?? null, ...eaClubMetadata(row.clubInfo),
      gamesPlayed: nonNegativeInteger(row.gamesPlayed), wins: nonNegativeInteger(row.wins), highestDivision: nonNegativeInteger(row.bestDivision),
    })) };
  } catch {
    const ranked = await json(`${VPG}rankings/teams/?query=${encodeURIComponent(query)}&limit=20&offset=0`, fetcher);
    if (!Array.isArray(ranked.data)) throw new Error('SOURCE_UNAVAILABLE');
    const candidates = ranked.data.filter(team => validSlug(team.slug)).slice(0, 8);
    const checked = await Promise.all(candidates.map(async candidate => {
      try {
        const team = await json(`${VPG}teams/${candidate.slug}/`, fetcher);
        return validId(team.ea_club_id) && typeof team.ea_club_name === 'string' && team.ea_club_name.trim()
          ? { id: String(team.ea_club_id), name: team.ea_club_name, platform: 'common-gen5', stadium: null, crestUrl: null, regionCode: null, regionId: null } : null;
      } catch { return null; }
    }));
    return { source: 'vpg', eaUnavailable: true, clubs: [...new Map(checked.filter(Boolean).map(club => [club.id, club])).values()] };
  }
}

export async function discoverVpg(eaId, fetcher = fetch, fallbackName = null) {
  if (!validId(eaId)) throw new Error('INVALID_ID');
  let club, source = 'ea';
  try {
    const info = await json(`${EA}clubs/info?platform=common-gen5&clubIds=${encodeURIComponent(eaId)}`, fetcher);
    club = info[eaId];
    if (!club || typeof club.name !== 'string') throw new Error('NOT_FOUND');
  } catch (error) {
    if (error.message === 'NOT_FOUND' || typeof fallbackName !== 'string' || !fallbackName.trim() || fallbackName.length > 100) throw error;
    club = { name: fallbackName.trim() }; source = 'vpg';
  }
  const identity = { id: String(eaId), name: club.name, platform: 'common-gen5', ...eaClubMetadata(club), stadium: club.customKit?.stadName ?? null };
  let ranked;
  try {
    ranked = await json(`${VPG}rankings/teams/?query=${encodeURIComponent(club.name)}&limit=20&offset=0`, fetcher);
    if (!Array.isArray(ranked.data)) throw new Error('SOURCE_UNAVAILABLE');
  } catch { return { source, club: identity, teams: [], incomplete: true }; }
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
  return { source, club: identity, teams,
    incomplete: ranked.data.length >= 20 || candidates.length < ranked.data.length || checks.some(team => team?.unavailable) };
}
export default async function handler(request) {
  if (request.method !== 'GET') return Response.json({ error: 'METHOD_NOT_ALLOWED' }, { status: 405 });
  const params = new URL(request.url).searchParams;
  const id = params.get('id');
  const query = params.get('q') ?? '';
  const name = params.get('name');
  if (name !== null && (!name.trim() || name.length > 100 || /[\u0000-\u001f]/.test(name))) return Response.json({ error: 'INVALID_QUERY' }, { status: 400 });
  if (id ? !validId(id) : query.trim().length < 3 || query.trim().length > 60 || /[\u0000-\u001f]/.test(query)) return Response.json({ error: 'INVALID_QUERY' }, { status: 400 });
  const key = id ? `id:${id}:${name ?? ''}` : `query:${query.trim().toLowerCase()}`;
  try {
    let entry = cache.get(key);
    if (!entry || Date.now() - entry.time > 120000) {
      entry = { time: Date.now(), data: id ? await discoverVpg(id, fetch, name) : await searchEaClubs(query) };
      if (cache.size >= 50) cache.delete(cache.keys().next().value);
      cache.set(key, entry);
    }
    return Response.json(entry.data, { headers: { 'Cache-Control': 'public, max-age=30, s-maxage=120' } });
  } catch (error) {
    return Response.json({ error: error.message === 'NOT_FOUND' ? 'NOT_FOUND' : 'SOURCE_UNAVAILABLE' }, { status: error.message === 'NOT_FOUND' ? 404 : 502, headers: { 'Cache-Control': 'no-store' } });
  }
}

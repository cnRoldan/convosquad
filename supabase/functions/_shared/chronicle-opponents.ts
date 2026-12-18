const root = 'https://api.virtualprogaming.com/public/';
const validId = (v: unknown) => /^[1-9]\d{0,19}$/.test(String(v));
const slug = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9_-]{1,100}$/i.test(v);
const clean = (v: unknown, max = 72) => typeof v === 'string' ? v.normalize('NFKC').replace(/[^\p{L}\p{M}\p{N} ._'&()\-]/gu,' ').replace(/\s+/gu,' ').trim().slice(0,max) : '';
const date = (v: unknown) => typeof v === 'string' ? Date.parse(v) : NaN;
const dayMs = 86_400_000;
const maxMatches = 6;
type Division = { name: string; community: string; season: number; level: number | null };
type Match = { name: string; eaId: string; playedAt: string; gf: number; ga: number; elo: { value: number; date: string; ours: number | null } | null };
type MatchContext = Match & { division: Division | null };
type Data = Record<string, unknown>;
const object = (v: unknown): Data => v && typeof v === 'object' && !Array.isArray(v) ? v as Data : {};
const rowsOf = (v: unknown) => Array.isArray(object(v).data) ? (object(v).data as unknown[]).map(object) : [];
const eloValue = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x > 0 && x < 10000;
const score = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= 99;
const comparableText = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase();
function divisionLevel(name: string) {
  const x = comparableText(name);
  if (/\b(?:zero|copa|cup|tournament|playoffs?)\b/.test(x)) return null;
  const spanish = /\b(primera|segunda|tercera|cuarta|quinta|sexta|septima|octava) division\b/.exec(x);
  if (spanish) return ['primera','segunda','tercera','cuarta','quinta','sexta','septima','octava'].indexOf(spanish[1]!)+1;
  const numeric = /\bdivision ([1-8])(?:[a-z]\b|\b)/.exec(x);
  if (numeric) return Number(numeric[1]);
  const english = /\bleague (one|two|three|four|five|six|seven|eight)\b/.exec(x);
  return english ? ['one','two','three','four','five','six','seven','eight'].indexOf(english[1]!)+1 : null;
}

// Official VPG España league identities; the feed does not certify their ordinal tier.
const spanishSuperliga = new Map([
  ['superliga-spain-a', { id: '1283', name: 'superliga espana impact game a' }],
  ['superliga-spain-b', { id: '2502', name: 'superliga espana impact game b' }],
]);
function isSpanishSuperliga(row: Data, name: string) {
  const league = typeof row.league_slug === 'string' ? spanishSuperliga.get(row.league_slug) : undefined;
  return !!league && row.community_slug === 'VPG-espana-ps5' &&
    String(row.league_id) === league.id && comparableText(name) === league.name;
}

function readMatch(raw: unknown): Match | null {
  const x = object(raw), name = clean(x.name), played = date(x.playedAt), ex = object(x.elo);
  if (!name || !validId(x.eaId) || !Number.isFinite(played) || !score(x.gf) || !score(x.ga)) return null;
  const measured = date(ex.observedAt);
  const elo = eloValue(ex.value) && measured <= played && measured >= played - 14*dayMs
    ? {value:ex.value,date:new Date(measured).toISOString().slice(0,10),ours:eloValue(ex.ours) ? ex.ours : null} : null;
  return { name,eaId:String(x.eaId),playedAt:x.playedAt as string,gf:x.gf,ga:x.ga,elo };
}
async function resolveFeed(name: string, id: string, get: (path: string) => Promise<unknown>) {
  const index = (s: string) => get(`rankings/teams/?query=${encodeURIComponent(s)}&limit=8&offset=0`);
  let candidates = rowsOf(await index(name));
  if (!candidates.length) {
    // A search hint only; never join by the substituted name.
    const normalized = name.replace(/0/g,'O');
    if (normalized !== name) candidates = rowsOf(await index(normalized));
  }
  const slugs = [...new Set(candidates.map(x=>x.slug).filter(slug))].slice(0,8);
  const teams = await Promise.all(slugs.map(async s => {
    const team = object(await get(`teams/${s}/`));
    return String(team.ea_club_id) === id && validId(team.id) ? { slug:s,id:String(team.id) } : null;
  }));
  const verified = teams.filter(x=>x!==null);
  if (verified.length !== 1) return [];
  const team = verified[0]!;
  return rowsOf(await get(`teams/${team.slug}/matches/?match_status=complete&limit=24&offset=0`))
    .filter(x=>String(x.home_id)===team.id || String(x.away_id)===team.id);
}
function atMatch(feed: Data[], playedAt: string): Division | null {
  const at = date(playedAt);
  const leagues = new Map<string, Division>();
  for (const x of feed) {
    const played = date(x.datetime);
    if (!(played <= at && played >= at-28*dayMs) || x.status !== 'complete' || x.tournament_name || x.tournament_id || x.tournament_slug || !slug(x.league_slug)) continue;
    const name=clean(x.league_name,52), community=clean(x.community_name,32), season=Number(x.season), level=divisionLevel(name);
    if ((level === null && !isSpanishSuperliga(x,name)) || !community || /\bzero\b/i.test(community) || !Number.isInteger(season) || season < 1 || season > 999) continue;
    leagues.set(`${x.league_slug}:${season}`,{name,community,season,level});
  }
  // League or season switches within the window are ambiguous, not a reason to guess.
  return leagues.size === 1 ? [...leagues.values()][0]! : null;
}
export async function collectChronicleOpponents(raw: unknown, fetcher: typeof fetch = fetch, signal = AbortSignal.timeout(9_000)): Promise<MatchContext[]> {
  const matches = (Array.isArray(raw) ? raw.slice(0,maxMatches) : []).map(readMatch).filter(x=>x!==null);
  const feeds = new Map<string, Promise<Data[]>>();
  const get = async (path: string) => {
    const response = await fetcher(root+path,{signal,redirect:'error',headers:{Accept:'application/json'}});
    if (!response.ok) throw new Error('VPG_UNAVAILABLE');
    return await response.json() as unknown;
  };
  return await Promise.all(matches.map(async match=>{
    if (!feeds.has(match.eaId)) feeds.set(match.eaId, resolveFeed(match.name,match.eaId,get).catch(()=>[]));
    const feed = await feeds.get(match.eaId)!;
    return {...match,division:atMatch(feed,match.playedAt)};
  }));
}
export function chronicleOpponentEvidence(matches: MatchContext[]) {
  // No third-party free text, external IDs or names in the model prompt.
  const ranked = (d: Division | null): d is Division & {level: number} => !!d && d.level !== null;
  const verified = matches.filter(x=>ranked(x.division) || x.elo);
  if (!verified.length) return undefined;
  const communities = [...new Set(verified.flatMap(x=>ranked(x.division) ? [x.division.community] : []))];
  return { covered:verified.length, reviewed:matches.length, games:verified.map(x=>({
    result:x.gf>x.ga ? 'win' : x.gf<x.ga ? 'loss' : 'draw',
    margin:x.gf-x.ga,
    ...(ranked(x.division) ? { tier:x.division.level, competitionGroup:communities.indexOf(x.division.community)+1, season:x.division.season } : {}),
    ...(x.elo?.ours ? { trackerEloGap:x.elo.value-x.elo.ours } : {}),
  })) };
}
export function chronicleOpponentText(matches: MatchContext[]) {
  const verified = matches.filter(x=>x.division || x.elo);
  if (!verified.length) return '';
  const lines=verified.map(x=>{
    const d=x.division;
    const context=[d ? `${d.name} de ${d.community} (T${d.season})` : '',
      x.elo ? `ELO de EA FC Stats Tracker: ${x.elo.value} (${x.elo.date})` : ''].filter(Boolean).join('; ');
    return `${x.name} (${x.gf}–${x.ga}): ${context}.`;
  });
  const missing = matches.length-verified.length;
  return `Nivel de los rivales · Amistosos: ${lines.join(' ')}${missing ? ` Sin nivel verificado en ${missing} de los partidos consultados.` : ''}`;
}

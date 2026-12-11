// Read only the JSON rendered on TransferPlay's public pages. Never execute page scripts.
export const transferPlay = 'https://transferplay.app';
const seasonPath = /^\/en\/organizations\/([a-z0-9-]{1,90})\/leagues\/([a-z0-9-]{1,90})\/([a-z0-9-]{1,90})$/;
const profilePath = /^\/en\/clubs\/[a-z0-9-]{1,90}$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const validDay = /^\d{4}-\d{2}-\d{2}$/;
const smallScore = v => Number.isInteger(v) && v >= 0 && v <= 999;
const label = value => typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 120;
const MAX_BYTES = 1500000;

function* renderedRows(html) {
  let flight = '';
  for (const match of html.matchAll(/<script>self\.__next_f\.push\((.*?)\)<\/script>/gs)) {
    try {
      const value = JSON.parse(match[1]);
      if (value?.[0] === 1 && typeof value[1] === 'string') flight += value[1];
    } catch { /* Non-JSON payload is not used. */ }
  }
  for (const line of flight.split('\n')) {
    const colon = line.indexOf(':');
    if (colon < 0 || !/^[0-9a-f]{1,12}$/.test(line.slice(0, colon))) continue;
    try { yield JSON.parse(line.slice(colon + 1)); } catch { /* Other React payloads are ignored. */ }
  }
}
function* objects(root) {
  const queue = [root];
  for (let count = 0; queue.length && count < 40000; count++) {
    const value = queue.pop();
    if (!value || typeof value !== 'object') continue;
    if (!Array.isArray(value)) yield value;
    for (const item of Object.values(value).reverse()) if (item && typeof item === 'object') queue.push(item);
  }
}
export function discoverRelays(html) {
  const urls = new Set();
  for (const row of renderedRows(html)) {
    if (Array.isArray(row) && row[0] === '$' && typeof row[3]?.href === 'string') {
      const standalone = seasonPath.exec(row[3].href);
      if (standalone && row[2] === `${standalone[2]}-${standalone[3]}` &&
          /(^|-)relampagos?(-|$)/.test(standalone[2] + '-' + standalone[3])) urls.add(transferPlay + standalone[0]);
    }
    if (!JSON.stringify(row).includes('COMPETITION HISTORY')) continue;
    for (const entry of objects(row)) {
      const path = typeof entry.href === 'string' ? seasonPath.exec(entry.href) : null;
      if (path && /(^|-)relampagos?(-|$)/.test(path[2] + '-' + path[3])) urls.add(transferPlay + path[0]);
    }
  }
  return [...urls];
}
const medalLabels = new Map([['🥇 First place',1],['🥈 Second place',2],['🥉 Third place',3]]);
function* elements(node) {
  const queue = [node];
  for (let count = 0; queue.length && count < 40000; count++) {
    const item = queue.pop();
    if (!Array.isArray(item)) continue;
    if (item[0] === '$') { yield item; queue.push(item[3]?.children); }
    else queue.push(...item.slice(0,120));
  }
}
function officialPodium(sections, profileSlug) {
  if (sections.length !== 1) return {};
  const medals = new Map(), slugs = new Set();
  for (const link of elements(sections[0])) {
    const href = link[3]?.href;
    if (typeof href !== 'string' || !profilePath.test(href)) continue;
    const slug = href.slice('/en/clubs/'.length);
    const ranks = [...elements(link[3].children)]
      .filter(el => el[1] === 'span' && medalLabels.has(el[3]?.children))
      .map(el => medalLabels.get(el[3].children));
    if (ranks.length !== 1 || medals.has(ranks[0]) || slugs.has(slug)) return {};
    medals.set(ranks[0],slug);
    slugs.add(slug);
  }
  if (!medals.has(1) || (medals.has(3) && !medals.has(2))) return {};
  for (const [rank,slug] of medals) if (slug === profileSlug) return {placement:rank};
  // Explicit lack of a medal only when the organizer showed a complete podium.
  return medals.size === 3 ? {placement:null} : {};
}
function dateInZone(iso, zone) {
  const date = new Date(iso);
  if (!Number.isFinite(+date)) return null;
  const parts = new Intl.DateTimeFormat('en-CA', {timeZone:zone, year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);
  const by = Object.fromEntries(parts.map(p => [p.type, p.value]));
  return `${by.year}-${by.month}-${by.day}`;
}
function canonicalPath(url) {
  if (!url.startsWith(transferPlay + '/')) throw new Error('unexpected_source');
  return url.slice(transferPlay.length);
}
export function inspectRelayResult(html, sourceUrl, job) {
  const route = seasonPath.exec(canonicalPath(sourceUrl));
  if (!route || !uuid.test(job.source_club_id)) throw new Error('unexpected_source');
  const podiumSections = [];
  let closed = false, feed = null, title = null;
  for (const node of renderedRows(html)) {
    if (Array.isArray(node) && node[1] === 'section' && node[3]?.id === 'winners') {
      podiumSections.push(node);
      closed ||= [...objects(node)].some(x => typeof x.__html === 'string' &&
        /^Season\s+finished$/i.test(x.__html.replace(/<[^>]*>/g, '').trim()));
    }
    for (const entry of objects(node)) {
      if (Array.isArray(entry.metadata)) {
        const text = entry.metadata.find(item => item?.[1] === 'title')?.[3]?.children;
        if (typeof text === 'string') title = text.split(' • ');
      }
      if (Array.isArray(node) && node[1] === 'section' && node[3]?.id === 'played_matches' &&
          entry.orgSlug === route[1] && entry.leagueSlug === route[2] && entry.seasonSlug === route[3] &&
          Array.isArray(entry.initialData)) feed = entry;
    }
  }
  if (!closed) return {state:'pending'};
  if (!feed || feed.validated !== true || feed.nextPageUrl !== null || feed.initialData.length > 120 ||
      !title || title.length !== 4 || title[3] !== 'TransferPlay' || !label(title[0]) ||
      !title[2].endsWith(' Tournaments')) throw new Error('unsupported_results_page');
  const organizer = title[2].slice(0, -' Tournaments'.length).trim();
  const name = title[0].trim();
  if (!label(organizer)) throw new Error('unsupported_results_page');

  const seen = new Set();
  const matches = [];
  for (const row of feed.initialData) {
    const home = row?.home_club, away = row?.away_club;
    const isHome = home?.id === job.source_club_id, isAway = away?.id === job.source_club_id;
    if (!isHome && !isAway) continue;
    const own = isHome ? home : away, opponent = isHome ? away : home;
    if (isHome === isAway || own.slug !== job.profile_slug || row.verified !== true || !uuid.test(row.id) ||
        seen.has(row.id) || !uuid.test(opponent?.id) || !label(opponent.name) ||
        !smallScore(own.score) || !smallScore(opponent.score) || typeof row.datetime !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}T/.test(row.datetime) || !row.datetime.endsWith('Z')) throw new Error('unverified_fixture');
    const day = dateInZone(row.datetime, job.timezone);
    if (!day || !validDay.test(day)) throw new Error('unverified_fixture');
    seen.add(row.id);
    matches.push({id:row.id, at:new Date(row.datetime).toISOString(), day, opponent:opponent.name.trim(),
      goalsFor:own.score, goalsAgainst:opponent.score});
  }
  if (!matches.length) return {state:'ignored'};
  matches.sort((a,b)=>a.at.localeCompare(b.at)||a.id.localeCompare(b.id));
  const day = matches[0].day;
  if (day < job.sync_from || day > job.sync_through) return {state:'ignored'};
  if (matches.length > 35 || +new Date(matches.at(-1).at) - +new Date(matches[0].at) >= 86400000) throw new Error('unverified_edition_window');
  return {state:'ready',event:{sourceUrl,name,organizer,day,...officialPodium(podiumSections,job.profile_slug),matches:matches.map(({day:_,...match})=>match)}};
}

export function readRelayResult(html, sourceUrl, job) {
  return inspectRelayResult(html, sourceUrl, job).event ?? null;
}

export async function fetchPublicTransferPlay(url, fetcher = fetch) {
  const path = canonicalPath(url);
  if (!seasonPath.test(path) && !profilePath.test(path)) throw new Error('unexpected_source');
  const response = await fetcher(url, {redirect:'error',headers:{accept:'text/html'},signal:AbortSignal.timeout(5500)});
  if (response.status === 429) throw new Error('rate_limited');
  if (!response.ok || !response.headers.get('content-type')?.startsWith('text/html') || !response.body)
    throw new Error('source_unavailable');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let html = '', size = 0;
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) return html + decoder.decode();
      size += value.byteLength;
      if (size > MAX_BYTES) { await reader.cancel(); throw new Error('source_too_large'); }
      html += decoder.decode(value,{stream:true});
    }
  } finally { reader.releaseLock(); }
}

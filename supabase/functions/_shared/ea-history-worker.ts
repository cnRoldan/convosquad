import { EA_API_ROOT, EA_HEADERS } from './ea-source.mjs';
export type HistoryJob = { period_id: string; club_id: string; ea_club_id: string; platform: string; began_at: string; lease_id: string };
export type HistoryBatch = { matches: { kind: string; data: unknown }[]; snapshots: Record<string, unknown>; errors: string[]; retrySeconds: number; rateLimited: boolean };
export async function collectEaHistory(job: HistoryJob, fetcher: typeof fetch = fetch): Promise<HistoryBatch> {
  const id = encodeURIComponent(job.ea_club_id);
  const query = `platform=common-gen5&clubIds=${id}`;
  const endpoints: [string, string][] = [
    ...['leagueMatch', 'friendlyMatch', 'playoffMatch'].map(kind => [kind, `clubs/matches?${query}&matchType=${kind}&maxResultCount=100`] as [string, string]),
    ['info', `clubs/info?${query}`], ['overall', `clubs/overallStats?${query}`],
    ['members', `members/stats?platform=common-gen5&clubId=${id}`],
    ['career', `members/career/stats?platform=common-gen5&clubId=${id}`],
    ['achievements', `club/playoffAchievements?platform=common-gen5&clubId=${id}`],
  ];
  const batch: HistoryBatch = { matches: [], snapshots: {}, errors: [], retrySeconds: 300, rateLimited: false };
  if (job.platform !== 'common-gen5' || !/^[1-9][0-9]{0,19}$/.test(job.ea_club_id)) throw new Error('Unsupported EA identity');
  const results = await Promise.allSettled(endpoints.map(async ([kind, path]) => {
    const response = await fetcher(EA_API_ROOT + path, { headers: EA_HEADERS, signal: AbortSignal.timeout(15000) });
    if (!response.ok) {
      if (response.status === 429) {
        batch.rateLimited = true;
        const retry = response.headers.get('retry-after') ?? '';
        const seconds = /^[0-9]+$/.test(retry) ? Number(retry) : (Date.parse(retry) - Date.now()) / 1000;
        batch.retrySeconds = Math.min(86400, Math.max(batch.retrySeconds, Number.isFinite(seconds) ? Math.ceil(seconds) : 1800));
      }
      throw new Error(kind);
    }
    const data = await response.json();
    if (kind.endsWith('Match')) {
      if (!Array.isArray(data) || data.some(match => !match || typeof match !== 'object' || !/^[1-9][0-9]{0,19}$/.test(String(match.matchId)) || !Number.isFinite(Number(match.timestamp)) || !match.clubs || !Object.hasOwn(match.clubs, job.ea_club_id))) throw new Error(kind);
      return { kind, matches: data };
    }
    if (data === null || typeof data !== 'object' || (kind === 'info' && !data[job.ea_club_id])) throw new Error(kind);
    return { kind, snapshot: data };
  }));
  results.forEach((result, index) => {
    if (result.status === 'fulfilled') {
      const value = result.value;
      if (value.matches) batch.matches.push(...value.matches.map(data => ({ kind: value.kind, data })));
      else batch.snapshots[value.kind] = value.snapshot;
    } else batch.errors.push(endpoints[index]![0]);
  });
  if (batch.errors.length) batch.retrySeconds = Math.max(batch.retrySeconds, 600);
  return batch;
}

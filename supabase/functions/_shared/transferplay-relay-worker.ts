import { discoverRelays, fetchPublicTransferPlay, inspectRelayResult, readRelayResult, transferPlay } from './transferplay-relays.mjs';

export type RelayJob = {
  club_id: string; lease_id: string; source_club_id: string; profile_slug: string; timezone: string;
  sync_from: string; sync_through: string; scheduled: string[]; known: string[]; podium?: string[];
};
export async function collectTransferPlay(job: RelayJob, fetchPage = fetchPublicTransferPlay) {
  let status: 'ok' | 'source_error' | 'rate_limited' = 'ok';
  function onError(cause: unknown) {
    if (cause instanceof Error && cause.message === 'rate_limited') status = 'rate_limited';
    else if (status === 'ok') status = 'source_error';
  }
  let discovered: string[] = [];
  try { discovered = discoverRelays(await fetchPage(`${transferPlay}/en/clubs/${job.profile_slug}`)); }
  catch (cause) { onError(cause); }
  const known = new Set(job.known);
  const revisit = new Set(job.podium ?? []);
  const candidates = [...new Set([...job.scheduled,...revisit,...discovered])].filter(url => revisit.has(url) || !known.has(url));
  const events: NonNullable<ReturnType<typeof readRelayResult>>[] = [];
  const checks: {url: string; state: string}[] = [];
  for (const url of candidates.slice(0,3)) {
    if (String(status) === 'rate_limited') break;
    try {
      const result = inspectRelayResult(await fetchPage(url), url, job);
      if (result.event) {
        events.push(result.event);
        if (!Object.hasOwn(result.event,'placement')) checks.push({url,state:'retry'});
      }
      else checks.push({url,state:result.state});
    } catch (cause) {
      onError(cause);
      if (String(status) !== 'rate_limited') checks.push({url,state:'retry'});
    }
  }
  return {events,status,checks,more:candidates.length>3};
}

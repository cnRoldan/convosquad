// Inputs are resolved server-side from club associations and provider metadata.
// The schedule window is a search hint, never permission to ingest or identify a match.
const valid = {youtube: /^[A-Za-z0-9_-]{11}$/, twitch: /^\d{1,30}$/};
const date = value => typeof value === "string" ? Date.parse(value) : NaN;
export function selectCandidates({start, end, now, startingXI, channels, videos}) {
  const starts = date(start), ends = date(end), at = date(now);
  if (!(ends > starts) || !(at >= ends + 2 * 3600000)) return [];
  const allowed = new Set(channels.filter(c => c.active && startingXI.includes(c.playerId))
    .filter(c => Object.hasOwn(valid,c.provider) && c.channelId)
    .map(c => JSON.stringify([c.provider,c.channelId])));
  const seen = new Set();
  return videos.filter(v => {
    if (!Object.hasOwn(valid,v.provider) || !valid[v.provider].test(v.videoId)
        || !allowed.has(JSON.stringify([v.provider,v.channelId]))) return false;
    const began = date(v.actualStartAt), finished = date(v.actualEndAt), uploaded = date(v.publishedAt);
    const overlaps = Number.isFinite(began) && began <= ends + 2*3600000
      && (Number.isFinite(finished) ? finished >= Math.max(began, starts) : began >= starts);
    const uploadInWindow = !Number.isFinite(began) && uploaded >= starts && uploaded <= at;
    if (!overlaps && !uploadInWindow) return false;
    const key = JSON.stringify([v.provider,v.videoId]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map(v => ({provider:v.provider,videoId:v.videoId,channelId:v.channelId,
      status:'awaiting_authorized_media_and_match_confirmation'}));
}

import { clubLocalDateTime } from './local-time.ts';

type Call = { startsAt: string; endsAt?: string | null; timezone: string };

export function homeCallUpPosition(call: Call, now: number): 'today' | 'upcoming' | 'ended' {
  const started = Date.parse(call.startsAt);
  const ends = call.endsAt ? Date.parse(call.endsAt) : null;
  if (!Number.isFinite(started) || (ends !== null && (!Number.isFinite(ends) || ends <= now))) return 'ended';
  // A call-up can remain active after local midnight; don't wait for the next
  // fetch to hide it when its actual end arrives.
  if (started <= now && ends !== null) return 'today';
  const date = clubLocalDateTime(call.timezone, new Date(started)).date;
  const today = clubLocalDateTime(call.timezone, new Date(now)).date;
  return date === today ? 'today' : date > today ? 'upcoming' : 'ended';
}

export type HomeGuestSummary = { trials: { available: number; total: number }; aids: { available: number; total: number } };
export function summarizeHomeGuests(trials: readonly {id:string}[], aids: readonly {id:string}[], votes: readonly {trial_id:string|null;aid_id:string|null}[]): HomeGuestSummary {
  const count = (entries: readonly {id:string}[], voted: (vote: typeof votes[number]) => string | null) => {
    const ids = new Set(entries.map(entry => entry.id));
    const confirmed = new Set(votes.map(voted).filter(id => id !== null && ids.has(id)));
    return { available: confirmed.size, total: ids.size };
  };
  return { trials: count(trials, vote => vote.trial_id), aids: count(aids, vote => vote.aid_id) };
}

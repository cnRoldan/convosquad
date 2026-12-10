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

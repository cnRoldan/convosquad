import { useCallback, useSyncExternalStore } from 'react';

// Only invalidation counters: links remain server-owned and scoped to the account and club.
const revisions = new Map<string, number>();
const listeners = new Map<string, Set<() => void>>();
const keyFor = (accountId: string | undefined, clubId: string | undefined) => JSON.stringify([accountId, clubId]);
export function invalidateEaLink(accountId: string | undefined, clubId: string | undefined) {
  const key = keyFor(accountId, clubId);
  revisions.set(key, (revisions.get(key) ?? 0) + 1);
  listeners.get(key)?.forEach(listener => listener());
}
export function useEaLinkRevision(accountId: string | undefined, clubId: string | undefined) {
  const key = keyFor(accountId, clubId);
  const subscribe = useCallback((listener: () => void) => {
    const group = listeners.get(key) ?? new Set<() => void>();
    group.add(listener); listeners.set(key, group);
    return () => { group.delete(listener); if (!group.size) listeners.delete(key); };
  }, [key]);
  const snapshot = useCallback(() => revisions.get(key) ?? 0, [key]);
  return useSyncExternalStore(subscribe, snapshot, () => 0);
}

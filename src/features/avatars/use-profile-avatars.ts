import { useCallback, useSyncExternalStore } from 'react';
import { useResource } from '@/hooks/use-resource';
import { avatarRevision, readProfileAvatars, subscribeToAvatarChanges } from './service';

export function useProfileAvatars(viewer: string | undefined, scope: string, ids: readonly (string | null)[]) {
  // Stable across renders and roster order changes. No polling and no per-card requests.
  const key = [...new Set(ids.filter((id): id is string => Boolean(id)))].sort().join(',');
  const changed = useSyncExternalStore(subscribeToAvatarChanges, avatarRevision, () => 0);
  const load = useCallback(() => readProfileAvatars(key.split(',')), [key]);
  return useResource(`profile-avatars:${viewer}:${scope}:${key}:${changed}`, load, Boolean(viewer && key));
}

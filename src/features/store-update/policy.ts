export type StorePlatform = 'ios' | 'android';
export type StoreUpdate = { mode: 'optional' | 'required'; latest: string; url: string };

export const updatePolicyUrl = 'https://convosquad.com/mobile/update-policy.json';
const storeUrls = {
  ios: 'https://apps.apple.com/app/id6824663674',
  android: 'https://play.google.com/store/apps/details?id=com.convosquad.app',
} as const;

function object(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}

function segments(value: unknown, pattern: RegExp): number[] | null {
  if (typeof value !== 'string' || value.length > 23 || value.trim() !== value || !pattern.test(value)) return null;
  const parts = value.split('.').map(Number);
  return parts.every(Number.isSafeInteger) ? parts : null;
}

function compare(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

const appPattern = /^\d{1,7}\.\d{1,7}\.\d{1,7}$/;

export function decideStoreUpdate(
  remote: unknown,
  platform: StorePlatform,
  installedVersion: string | null,
  deviceOS: string | number,
): StoreUpdate | null {
  const manifest = object(remote);
  if (manifest?.schemaVersion !== 1) return null;
  const rule = object(manifest[platform]);
  if (rule?.storeReady !== true) return null;
  const latest = segments(rule.latest, appPattern);
  const installed = segments(installedVersion, appPattern);
  const minimum = rule.minimum === null ? null : segments(rule.minimum, appPattern);
  const osPattern = platform === 'ios' ? /^\d{1,3}(?:\.\d{1,3}){0,2}$/ : /^\d{1,3}$/;
  const minimumOS = segments(rule.minimumOS, osPattern);
  const os = segments(String(deviceOS), osPattern);
  if (!latest || !installed || !os || !minimumOS || compare(os, minimumOS) < 0 ||
      compare(installed, latest) >= 0 ||
      (rule.minimum !== null && (!minimum || compare(minimum, latest) > 0))) return null;
  return {
    mode: minimum && compare(installed, minimum) < 0 ? 'required' : 'optional',
    latest: String(rule.latest),
    url: storeUrls[platform],
  };
}

export async function fetchStoreUpdate(
  platform: StorePlatform,
  installed: string | null,
  deviceOS: string | number,
  signal: AbortSignal,
  request: typeof fetch = fetch,
): Promise<StoreUpdate | null> {
  try {
    const response = await request(updatePolicyUrl, {
      signal,
      headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
    });
    if (signal.aborted || !response.ok ||
        !response.headers.get('content-type')?.toLowerCase().includes('application/json')) return null;
    const manifest: unknown = await response.json();
    return signal.aborted ? null : decideStoreUpdate(manifest, platform, installed, deviceOS);
  } catch {
    return null;
  }
}

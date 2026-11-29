// VPG's public website renders its team image IDs via this Cloudflare delivery
// route and the smThumb variant. Accept IDs, never provider-supplied URLs.
const VPG_CREST_ROOT = 'https://virtualprogaming.com/cdn-cgi/imagedelivery/cl8ocWLdmZDs72LEaQYaYw/';
const VARIANT = '/smThumb';
// Allow a provider-defined ID (including a safe filename or path) but never
// schemes, queries, fragments, escaped separators, or traversal segments.
const SAFE_IMAGE_ID = /^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*(?:\/[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*)*$/;

export function vpgLogoUrl(id) {
  return typeof id === 'string' && id.length <= 200 && SAFE_IMAGE_ID.test(id)
    ? VPG_CREST_ROOT + id + VARIANT
    : null;
}

export function isVpgLogoUrl(value) {
  if (typeof value !== 'string' || !value.startsWith(VPG_CREST_ROOT) || !value.endsWith(VARIANT)) return false;
  const id = value.slice(VPG_CREST_ROOT.length, -VARIANT.length);
  return vpgLogoUrl(id) === value;
}

export function teamInitials(name) {
  const words = name.normalize('NFC').match(/[\p{L}\p{N}]+/gu) ?? [];
  const initials = words.length > 1 ? words.slice(0, 2).map(word => Array.from(word)[0]).join('') : Array.from(words[0] ?? '').slice(0, 2).join('');
  return Array.from(initials.toUpperCase()).slice(0, 2).join('') || '—';
}

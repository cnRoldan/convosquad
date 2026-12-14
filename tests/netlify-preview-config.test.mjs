import assert from 'node:assert/strict';
import { test } from 'node:test';
import { netlifyPreviewEnvironment } from '../scripts/netlify-preview-config.mjs';

const release = {
  NETLIFY: 'true', CONTEXT: 'deploy-preview', SITE_NAME: 'convosquad', HEAD: 'release/1.1.3',
  REVIEW_ID: '84', DEPLOY_PRIME_URL: 'https://deploy-preview-84--convosquad.netlify.app',
};
test('only the exact release preview can use ConvoSquad sign-in', () => {
  const env = netlifyPreviewEnvironment(release);
  assert.equal(env.EXPO_PUBLIC_SUPABASE_URL, 'https://cirdgzlecufhcgkszbvt.supabase.co');
  assert.match(env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY, /^sb_publishable_[A-Za-z0-9_-]+$/);
  assert.equal(env.EXPO_PUBLIC_CHRONICLE_PREVIEW, '');
  for (const [field, value] of Object.entries(release)) {
    const other = netlifyPreviewEnvironment({ ...release, [field]: value + '-other' });
    assert.equal(other.EXPO_PUBLIC_SUPABASE_URL, 'https://preview.invalid');
    assert.equal(other.EXPO_PUBLIC_CHRONICLE_PREVIEW, '1');
  }
});

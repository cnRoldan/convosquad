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

test('real Analyst access only in the exact isolated pilot preview',()=>{
  const flags={...release,HEAD:'pilot/analyst-match-chat',REVIEW_ID:'86',DEPLOY_PRIME_URL:'https://deploy-preview-86--convosquad.netlify.app'};
  assert.equal(netlifyPreviewEnvironment(flags).EXPO_PUBLIC_ANALYST_ARCHIVE_PILOT,'1');
  assert.equal(netlifyPreviewEnvironment(flags).EXPO_PUBLIC_TWITCH_PILOT_CLUB_ID,'48cd1cb9-52e7-4486-aa75-15479d2c407f');
  for(const [k,v] of Object.entries(flags)){
    const o=netlifyPreviewEnvironment({...flags,[k]:v+'x',EXPO_PUBLIC_ANALYST_ARCHIVE_PILOT:'1'});
    assert.equal(o.EXPO_PUBLIC_ANALYST_ARCHIVE_PILOT,'');
    assert.equal(o.EXPO_PUBLIC_ANALYST_PILOT_CLUB_ID,'');
    assert.equal(o.EXPO_PUBLIC_TWITCH_PILOT_CLUB_ID,'');
  }
});

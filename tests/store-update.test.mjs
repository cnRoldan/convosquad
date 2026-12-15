import { readFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { decideStoreUpdate, fetchStoreUpdate, updatePolicyUrl } from '../src/features/store-update/policy.ts';

const ios = { latest: '1.2.0', minimum: null, storeReady: true, minimumOS: '16.4' };
const android = { latest: '1.10.0', minimum: '1.8.0', storeReady: true, minimumOS: '26' };
const policy = { schemaVersion: 1, ios, android };

test('shipped manifest is inert on both stores', () => {
  const shipped = JSON.parse(readFileSync(new URL('../public/mobile/update-policy.json', import.meta.url), 'utf8'));
  assert.equal(decideStoreUpdate(shipped, 'ios', '1.1.3', '26.0'), null);
  assert.equal(decideStoreUpdate(shipped, 'android', '1.1.3', 36), null);
});

test('platforms can be disabled or enforced independently and store targets are fixed', () => {
  assert.deepEqual(decideStoreUpdate({ ...policy, ios: { ...ios, url: 'https://example.com' } }, 'ios', '1.1.3', '18.0'), {
    mode: 'optional', latest: '1.2.0', url: 'https://apps.apple.com/app/id6824663674',
  });
  assert.deepEqual(decideStoreUpdate({ ...policy, ios: null }, 'android', '1.7.9', 34), {
    mode: 'required', latest: '1.10.0', url: 'https://play.google.com/store/apps/details?id=com.convosquad.app',
  });
});

test('latest and newer apps are unaffected; users on the minimum may defer', () => {
  assert.equal(decideStoreUpdate(policy, 'android', '1.8.0', 26).mode, 'optional');
  assert.equal(decideStoreUpdate(policy, 'android', '1.9.9', 26).mode, 'optional');
  assert.equal(decideStoreUpdate(policy, 'android', '1.10.0', 26), null);
  assert.equal(decideStoreUpdate(policy, 'android', '1.10.1', 26), null);
});

test('incompatible devices and unverified store releases never receive a prompt', () => {
  assert.equal(decideStoreUpdate(policy, 'ios', '1.1.3', '16.3.9'), null);
  assert.equal(decideStoreUpdate(policy, 'android', '1.1.3', 25), null);
  assert.equal(decideStoreUpdate({ ...policy, android: { ...android, storeReady: false } }, 'android', '1.1.3', 36), null);
  assert.equal(decideStoreUpdate(policy, 'ios', '1.1.3', 'unknown'), null);
});

test('malformed, incomplete and contradictory policies fail open', () => {
  for (const candidate of [
    null, {}, { ...policy, schemaVersion: 2 },
    { ...policy, android: { ...android, minimum: '1.11.0' } },
    { ...policy, android: { ...android, minimum: '' } },
    { ...policy, android: { ...android, minimumOS: '8.0' } },
    { ...policy, android: { ...android, latest: '1.10.0-beta' } },
  ]) assert.equal(decideStoreUpdate(candidate, 'android', '1.1.3', 36), null);
  assert.equal(decideStoreUpdate(policy, 'android', null, 36), null);
});

test('network errors, CDN fallbacks, invalid JSON and cancelled requests never block', async () => {
  const active = new AbortController().signal;
  const cancelled = new AbortController();
  cancelled.abort();
  const response = (body, status = 200, type = 'application/json') => new Response(body, {
    status, headers: { 'content-type': type },
  });
  const requests = [
    () => { throw new Error('offline'); },
    () => response(JSON.stringify(policy), 503),
    () => response('<html />', 200, 'text/html'),
    () => response('invalid json'),
  ];
  for (const request of requests) assert.equal(await fetchStoreUpdate('android', '1.1.3', 36, active, request), null);
  assert.equal(await fetchStoreUpdate('android', '1.1.3', 36, cancelled.signal, () => response(JSON.stringify(policy))), null);
  const updated = await fetchStoreUpdate('android', '1.1.3', 36, active, (url, opts) => {
    assert.equal(url, updatePolicyUrl);
    assert.equal(opts.headers['Cache-Control'], 'no-cache');
    return response(JSON.stringify(policy));
  });
  assert.equal(updated.mode, 'required');
});

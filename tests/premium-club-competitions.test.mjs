import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeVpgHandler } from '../netlify/functions/vpg.mjs';

const club = '00000000-0000-4000-8000-000000000001';
const url = `https://convosquad.example/.netlify/functions/vpg?team=club&club=${club}`;

test('VPG proxy checks active club access before every reply, including responses from cache', async () => {
  const calls = [];
  let allowed = true, eaId = '123', loads = 0;
  const handler = makeVpgHandler({
    entries: new Map(), supabaseUrl: 'https://project.example.test', publishableKey: 'fixture-key',
    fetcher: async (target, options) => {
      assert.equal(target.origin, 'https://project.example.test');
      assert.deepEqual(JSON.parse(options.body), { p_club_id: club });
      assert.equal(options.headers.authorization,'Bearer fixture');
      calls.push(target.pathname);
      return Response.json(target.pathname.endsWith('/read_club_premium') ? allowed : { ea_club_id: eaId });
    },
    loader: async () => { loads++; return { team: { eaId: 123 }, competitions: [], matches: [] }; },
  });
  assert.equal((await handler(new Request(url))).status,401);
  assert.deepEqual(calls,[]);
  const request = () => new Request(url, { headers: { authorization: 'Bearer fixture' } });
  allowed = false;
  assert.equal((await handler(request())).status,403);
  assert.equal(loads,0);
  allowed = true;
  const unlocked = await handler(request());
  assert.equal(unlocked.status,200);
  assert.equal(unlocked.headers.get('cache-control'),'private, no-store');
  assert.equal(loads,1);
  allowed = false;
  assert.equal((await handler(request())).status,403);
  allowed = true; eaId = '456';
  assert.equal((await handler(request())).status,403);
  assert.equal(loads,1);
});

test('VPG fails closed for unconfigured access or invalid club entitlement', async () => {
  const req = new Request(url,{headers:{authorization:'Bearer fixture'}});
  const unavailable = makeVpgHandler({ supabaseUrl:'',publishableKey:'' });
  assert.equal((await unavailable(req)).status,503);
  const denied = makeVpgHandler({supabaseUrl:'https://project.example.test',publishableKey:'key',
    fetcher:async()=>Response.json({}, {status:403}),loader:async()=>assert.fail('provider must not be called')});
  assert.equal((await denied(req)).status,403);
});

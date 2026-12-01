import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeAnalystHandler, evidenceFor } from '../supabase/functions/_shared/club-analyst.mjs';

const clubId = '48000000-0000-4000-8000-000000000001';
const userId = '48000000-0000-4000-8000-000000000002';
const otherClub = '48000000-0000-4000-8000-000000000003';
const url = 'https://project.example.test';
const plan = { task: 'compare', mode: 'all', metric: 'goals' };
const match = (i,gf,ga,type='friendlyMatch') => ({
  id: String(i), type, at: new Date(Date.UTC(2026, 10, i)).toISOString(),
  club: { score: gf }, opponents: [{ score: ga, details: { name: 'Private fixture rival' } }],
});
const history = {
  eaClubId: '16306', totalMatches: 12, warning: true, sensitive: 'fixture-private',
  matches: [match(30,'8','1','leagueMatch'), ...Array.from({ length: 10 }, (_,i) => match(i+1, i < 5 ? '1' : '3', '2')), match(18, null, '2')],
  players: [{ name: 'Private fixture player', goals: 2, passes_completed: 30 }, { name: 'Missing', goals: null }],
};

function setup({ active = 'true', membership = true, premium = true, allowance = 'reserved', archive = history, modeArchives = {}, returnedPlan = plan, authenticated = true } = {}) {
  const values = { SUPABASE_URL: url, SUPABASE_ANON_KEY: 'public', SUPABASE_SERVICE_ROLE_KEY: 'service',
    ANALYST_PILOT_ENABLED: active, ANALYST_PILOT_CLUB_IDS: clubId, ANALYST_OPENAI_API_KEY: 'secret' };
  const requests = [];
  const handler = makeAnalystHandler(name => values[name], async (target, options) => {
    const path = new URL(target).pathname;
    const body = options.body ? JSON.parse(options.body) : null;
    requests.push({target, path, body, headers: options.headers});
    if (path === '/auth/v1/user') return Response.json({ id: userId }, { status: authenticated ? 200 : 401 });
    if (path === '/rest/v1/club_members') return Response.json(membership ? [{ club_id: clubId }] : []);
    if (path === '/rest/v1/rpc/read_club_premium') return Response.json(premium);
    if (path === '/rest/v1/rpc/read_ea_club_history') return Response.json(modeArchives[body.p_match_type] ?? archive);
    if (path === '/rest/v1/rpc/reserve_club_analyst_request') return Response.json(allowance);
    if (target === 'https://api.openai.com/v1/responses') {
      return Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(returnedPlan) }] }] });
    }
    throw new Error('unexpected target');
  });
  const call = (body, authorized = true) => handler(new Request('https://function.example.test', {
    method: 'POST', headers: authorized ? { authorization: 'Bearer fixture' } : {},
    body: JSON.stringify({ clubId, action: 'ask', question: '¿Marcamos más?', ...body }),
  }));
  return { requests, call };
}

test('disabled, other clubs, unverified sessions and non-members have no provider access', async () => {
  for (const [options, payload, authorized, check] of [
    [{ active: 'false' }, {}, true, 'disabled'],
    [{}, { clubId: otherClub }, true, 'disabled'],
    [{}, {}, false, 'unauthorized'],
    [{ authenticated: false }, {}, true, 'unauthorized'],
    [{ membership: false }, {}, true, 'forbidden'],
  ]) {
    const { call, requests } = setup(options);
    assert.equal((await (await call(payload,authorized)).json()).code, check);
    assert.ok(requests.every(x => !x.target.includes('api.openai.com') && !x.path.includes('/rpc/')));
  }
});
test('status, invalid input, no archive and exhausted budget do not spend', async () => {
  for (const [options, payload, code] of [
    [{}, { action: 'status' }, 'ready'],
    [{}, { question: 'x'.repeat(401) }, 'invalid'],
    [{}, { question: 'x'.repeat(4200) }, 'invalid'],
    [{ archive: { eaClubId: '1', totalMatches: 0 } }, {}, 'no_archive'],
    [{ allowance: 'quota' }, {}, 'quota'],
  ]) {
    const { call, requests } = setup(options);
    assert.equal((await (await call(payload)).json()).code, code);
    assert.ok(requests.every(x => !x.target.includes('api.openai.com')));
  }
});
test('only the question and a validated prior plan go to Luna; archive reads use member auth', async () => {
  const { call, requests } = setup({ returnedPlan: { ...plan, mode:'friendlyMatch' } });
  const data = await (await call({ previous: { ...plan, role: 'must not forward', clubId: otherClub } })).json();
  assert.equal(data.code, 'answer');
  assert.equal(data.evidence.current.gf, 15);
  assert.equal(data.evidence.previous.gf, 5);
  assert.equal(data.evidence.available, 10);
  assert.equal(data.evidence.partial, true);
  const provider = requests.find(x => x.target.includes('api.openai.com'));
  assert.equal(provider.body.model,'gpt-6-luna');
  assert.equal(provider.body.store, false);
  assert.equal(provider.body.service_tier, 'default');
  assert.equal(provider.body.max_output_tokens, 650);
  assert.deepEqual(JSON.parse(provider.body.input), { question: '¿Marcamos más?', previous: plan });
  assert.equal(JSON.stringify(provider.body).includes('Private fixture'),false);
  assert.equal(JSON.stringify(provider.body).includes(clubId),false);
  assert.deepEqual(requests.filter(x => x.path.endsWith('read_ea_club_history')).map(x => [x.body,x.headers.authorization]),[
    [{p_club_id:clubId},'Bearer fixture'],
    [{p_club_id:clubId,p_match_type:'friendlyMatch'},'Bearer fixture'],
  ]);
  assert.ok(requests.findIndex(x=>x.path.endsWith('reserve_club_analyst_request')) < requests.indexOf(provider));
});
test('rejects unknown provider commands, refuses mixed comparisons and does not invent scores or leaders', async () => {
  const bad = setup({returnedPlan:{...plan,task:'write_database'}});
  assert.equal((await bad.call({})).status,503);
  const leagueOnly = evidenceFor(history,{...plan,mode:'leagueMatch'});
  assert.equal(leagueOnly.current,null, 'friendly results cannot fill the requested league sample');
  assert.equal(leagueOnly.available,1);
  const recent = evidenceFor(history,{...plan,task:'recent'});
  assert.equal(recent.current.count,5);
  assert.equal(recent.current.scored,4);
  assert.equal(recent.current.matches.find(x=>x.gf===null).ga,null);
  assert.deepEqual(evidenceFor(history,{...plan,task:'leaders',metric:'passes_completed'}).rows,[{name:'Private fixture player',value:30}]);
});


test('mode-free comparison skips a newer incomplete mode; explicit mode never substitutes another', async () => {
  const friendlies = history.matches.filter(m => m.type === 'friendlyMatch' && m.club.score !== null);
  const sparse = match(30, null, '1', 'playoffMatch');
  const archive = { ...history, matches: [sparse, ...friendlies] };
  const indirect = await (await setup({ archive }).call({})).json();
  assert.equal(indirect.evidence.mode, 'friendlyMatch');
  assert.equal(indirect.evidence.current.gf, 15);
  assert.equal(indirect.evidence.previous.gf, 5);
  const explicit = await (await setup({ archive, returnedPlan: { ...plan, mode: 'playoffMatch' } }).call({})).json();
  assert.equal(explicit.evidence.mode, 'playoffMatch');
  assert.equal(explicit.evidence.current, null);
  assert.equal(explicit.evidence.available, 0);
});

test('probes individual mode pages when the newest scored mode lacks coverage in the mixed page', async () => {
  const league = Array.from({ length: 10 }, (_,i) => match(i + 20, '2', '1', 'leagueMatch'));
  const archive = { ...history, matches: [league[9], ...history.matches.filter(m => m.type === 'friendlyMatch')] };
  const { call, requests } = setup({ archive, modeArchives: { leagueMatch: { ...archive, matches: league } } });
  const reply = await (await call({})).json();
  assert.equal(reply.evidence.mode, 'leagueMatch');
  assert.equal(reply.evidence.current.gf, 10);
  assert.equal(reply.evidence.previous.gf, 10);
  assert.equal(requests.filter(x => x.target.includes('api.openai.com')).length, 1);
  assert.deepEqual(requests.filter(x => x.path.endsWith('read_ea_club_history')).map(x => x.body.p_match_type),
    [undefined, 'friendlyMatch', 'leagueMatch', 'playoffMatch']);
});

test('mode-free comparison without sufficient results reports coverage of one mode only', () => {
  const archive = { ...history, matches: [match(30, '3', '0', 'playoffMatch'), match(20, '1', '0'), match(19, '1', '0')] };
  const data = evidenceFor(archive,plan);
  assert.equal(data.mode, 'friendlyMatch');
  assert.equal(data.available, 2);
  assert.equal(data.current, null);
  assert.equal(data.previous, null);
});

test('free clubs cannot open the Pilot or consume an archive, quota, or model request', async () => {
  for (const action of ['status', 'ask']) {
    const { call, requests } = setup({ premium: false });
    assert.equal((await (await call({ action })).json()).code, 'forbidden');
    assert.equal(requests.filter(r => r.path.includes('/rpc/')).length, 1);
    assert.ok(!requests.some(r => r.target.includes('api.openai.com')));
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chronicleDelayMs, prepareChronicle, requestChronicleDraft } from '../supabase/functions/_shared/chronicle-ai.ts';

const endsAt = '2026-12-10T00:00:00Z';
const due = Date.parse(endsAt) + chronicleDelayMs;
const current = {playerKey:'player-private', archiveContext:'club-private', scope:'leagueMatch', position:'midfielder',
  matchId:'current-match', callId:'current-call', playedAt:'2026-12-09T23:10:00Z', seconds:1800,
  goals:0, assists:null, passesMade:12, passesAttempted:17};
const past = (n, changes={}) => ({...current, matchId:`match-${n}`, callId:`call-${n}`, playedAt:`2026-12-0${n}T22:00:00Z`,
  seconds:3600, goals:1, assists:0, passesMade:5, passesAttempted:10, ...changes});
const session = {callId:current.callId, endsAt, revision:'private-revision', status:'closed', premium:true,
  current:[current], previous:[past(5),past(6),past(7)]};

test('eligibility is two real hours after the saved end, not the start or midnight', async () => {
  const never = async () => assert.fail('model should not be called');
  assert.deepEqual(await requestChronicleDraft(session,due-1,never),{state:'waiting',eligibleAt:due});
  assert.equal(prepareChronicle(session,due).state,'ready');
  assert.equal((await requestChronicleDraft({...session,premium:false},due,never)).state,'not_eligible');
  assert.equal((await requestChronicleDraft({...session,status:'cancelled'},due,never)).state,'not_eligible');
  assert.equal((await requestChronicleDraft({...session,revision:null},due,never)).state,'needs_review');
  assert.equal((await requestChronicleDraft({...session,current:[]},due,never)).state,'awaiting_data');
});

test('same role, EA archive and mode only; time and missing stats remain explicit', () => {
  const { evidence:[e] } = prepareChronicle({...session, previous:[
    ...session.previous,past(4,{position:'forward'}),past(3,{archiveContext:'other-context'}),past(8,{scope:'friendlyMatch'}),
  ]},due);
  assert.deepEqual(e.current.goals,{total:0,observed:1,secondsObserved:1800});
  assert.deepEqual(e.current.assists,{total:null,observed:0,secondsObserved:0});
  assert.deepEqual(e.current.passing,{observed:1,made:12,attempts:17});
  assert.equal(e.baseline.sessions,3);
  assert.equal(e.baseline.seconds,10800);
  assert.deepEqual(e.baseline.passing,{observed:3,made:15,attempts:30});
  assert.equal(prepareChronicle({...session, previous:[past(4),past(5)]},due).evidence[0].baseline,null);
});

test('does not turn a planned or conflicting player record into an appearance', () => {
  assert.equal(prepareChronicle({...session,current:[{...current,seconds:0}]},due).state,'awaiting_data');
  assert.equal(prepareChronicle({...session,current:[current,{...current,goals:1}]},due).state,'awaiting_data');
  assert.equal(prepareChronicle({...session,current:[current,current]},due).evidence[0].current.matches,1);
});

test('calls a model adapter with pseudonyms only, and rejects references missing from the evidence', async () => {
  const selected = await requestChronicleDraft(session,due,async input => {
    const serialized=JSON.stringify(input);
    for(const secret of ['player-private','club-private','private-revision','current-call','current-match']) assert.equal(serialized.includes(secret),false);
    assert.equal(input.evidence[0].player,'P1');
    return { headline:'Más precisión, menos minutos', observations:[{
      text:'P1 encontró el pase con más frecuencia que en sus tres convocatorias de referencia, aunque esta vez jugó menos.',
      evidenceIds:['E1'],
    }]};
  });
  assert.equal(selected.state,'draft');
  assert.match(selected.draft.observations[0].text,/menos/);
  await assert.rejects(requestChronicleDraft(session,due,async () => ({headline:'Sin apoyo',observations:[{text:'X',evidenceIds:['E99']}]})),/Invalid/);
});

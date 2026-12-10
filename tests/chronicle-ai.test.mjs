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
  assert.deepEqual(e.current.goals,{total:0,observed:1,secondsObserved:1800,measuredSessions:1});
  assert.deepEqual(e.current.assists,{total:null,observed:0,secondsObserved:0,measuredSessions:0});
  assert.deepEqual(e.current.passing,{observed:1,made:12,attempts:17,secondsObserved:1800,measuredSessions:1});
  assert.equal(e.baseline.sessions,3);
  assert.equal(e.baseline.seconds,10800);
  assert.deepEqual(e.baseline.passing,{observed:3,made:15,attempts:30,secondsObserved:10800,measuredSessions:3});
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
      scope:'leagueMatch', text:'P1 encontró el pase con más frecuencia que en sus tres convocatorias de referencia, aunque esta vez jugó menos.',
      evidenceIds:['E1'],
    }]};
  });
  assert.equal(selected.state,'draft');
  assert.match(selected.draft.observations[0].text,/menos/);
  await assert.rejects(requestChronicleDraft(session,due,async () => ({headline:'Sin apoyo',observations:[{scope:'leagueMatch',text:'X',evidenceIds:['E99']}]})),/Invalid/);
});

const twoPlayers = {...session, current: [
  {...current, displayName: 'Dani'},
  {...current, playerKey: 'second-player', displayName: 'Álex', passesMade: 9, passesAttempted: 10},
]};

test('rejects a player in an observation citing only another player', async () => {
  await assert.rejects(requestChronicleDraft(twoPlayers, due, async () => ({
    headline: 'Juego con balón',
    observations: [{scope:'leagueMatch',text: 'P2 completó 12 de 17 pases.', evidenceIds: ['E1']}],
  })), /Invalid chronicle draft/);
});

test('rejects a named headline without backing in the cited observations', async () => {
  await assert.rejects(requestChronicleDraft(twoPlayers, due, async () => ({
    headline: 'P2, protagonista con balón',
    observations: [{scope:'leagueMatch',text: 'P1 completó 12 de 17 pases.', evidenceIds: ['E1']}],
  })), /Invalid chronicle draft/);
});

test('preserves a two-player comparison with both citations and supports names across observations', async () => {
  const compared = await requestChronicleDraft(twoPlayers, due, async () => ({
    headline: 'P1 y P2 con balón',
    observations: [{scope:'leagueMatch',text: 'P1 completó 12 de 17 pases y P2, 9 de 10.', evidenceIds: ['E1', 'E2']}],
  }));
  assert.equal(compared.draft.headline, 'Dani y Álex con balón');
  assert.deepEqual(compared.draft.observations, [
    {text: 'Liga EA: Dani completó 12 de 17 pases y Álex, 9 de 10.', evidenceIds: ['E1', 'E2']},
  ]);
  const separate = await requestChronicleDraft(twoPlayers, due, async () => ({
    headline: 'P1 y P2 con balón',
    observations: [
      {scope:'leagueMatch',text: 'P1 completó 12 de 17 pases.', evidenceIds: ['E1']},
      {scope:'leagueMatch',text: 'P2 completó 9 de 10 pases.', evidenceIds: ['E2']},
    ],
  }));
  assert.equal(separate.draft.headline, 'Dani y Álex con balón');
});

test('three rows on one prior night do not make a comparable metric', () => {
  const previous = [
    past(5), past(5,{matchId:'same-night-2'}), past(5,{matchId:'same-night-3'}),
    past(6,{passesMade:null,passesAttempted:null}), past(7,{passesMade:null,passesAttempted:null}),
  ];
  const {evidence:[e]} = prepareChronicle({...session, previous},due);
  assert.equal(e.baseline.sessions,3);
  assert.equal(e.baseline.passing,null);
  assert.equal(e.baseline.goals.measuredSessions,3);
  assert.equal(e.baseline.goals.observed,5);
});

test('arranged friendlies lead the model input and defenders remain comparable in the same mode', async () => {
  const defender = {...current,matchId:'friendly-today',scope:'friendlyMatch',position:'defender',goals:0};
  const previous = [...session.previous,...[5,6,7].map(n=>past(n,{
    matchId:'friendly-'+n,scope:'friendlyMatch',position:'defender',goals:0,passesMade:9,passesAttempted:10,
  }))];
  const result = await requestChronicleDraft({...session,current:[current,defender],previous},due,async input=>{
    assert.deepEqual(input.evidence.map(e=>[e.id,e.scope,e.position]),[
      ['E1','friendlyMatch','defender'],['E2','leagueMatch','midfielder'],
    ]);
    assert.deepEqual([input.evidence[0].baseline.passing.made,input.evidence[1].baseline.passing.made],[27,15]);
    assert.match(input.editorBrief,/Liga EA.*contexto secundario/);
    assert.match(input.editorBrief,/evidencia útil de los defensas/);
    return {headline:'El pase de P1 desde atrás',observations:[
      {scope:'friendlyMatch',text:'P1 completó 12 de 17 pases como defensa.',evidenceIds:['E1']},
    ]};
  });
  assert.equal(result.state,'draft');
});

const acrossModes = {...session, current: [
  {...current, displayName:'Dani'},
  {...current, matchId:'friendly', scope:'friendlyMatch', goals:1, displayName:'Dani'},
]};

test('a Liga EA row cannot support a friendly or mixed-mode observation', async () => {
  for (const bad of [
    {scope:'friendlyMatch', evidenceIds:['E2']},
    {scope:'friendlyMatch', evidenceIds:['E1','E2']},
    {scope:'night', evidenceIds:['E1','E2']},
    {scope:'__proto__', evidenceIds:['E1']},
    {evidenceIds:['E2']},
  ]) {
    await assert.rejects(requestChronicleDraft(acrossModes,due,async () => ({
      headline:'Dos señales', observations:[{text:'P1 tuvo más continuidad con balón.',...bad}],
    })),/Invalid chronicle draft/);
  }
});

test('rejects explicit whole-night or unstructured goals claims in observations and headline', async () => {
  for (const text of ['P1 no marcó en la noche','En los amistosos, P1 no marcó','P1 se quedó sin goles.', 'P1 tuvo más precisión en toda la convocatoria.']) {
    await assert.rejects(requestChronicleDraft(acrossModes,due,async () => ({
      headline:'Dos señales',observations:[{scope:'leagueMatch',text,evidenceIds:['E2']}],
    })),/Invalid chronicle draft/);
    await assert.rejects(requestChronicleDraft(acrossModes,due,async () => ({
      headline:text,observations:[{scope:'leagueMatch',text:'P1 encontró pases.',evidenceIds:['E2']}],
    })),/Invalid chronicle draft/);
  }
});

test('renders verified goals by scope and places the friendly first regardless of model order', async () => {
  const {draft} = await requestChronicleDraft(acrossModes,due,async () => ({
    headline:'Dos lecturas de P1',
    observations:[
      {scope:'leagueMatch',text:'P1 participó en la circulación.',evidenceIds:['E2'],goalEvidenceId:'E2'},
      {scope:'friendlyMatch',text:'P1 aportó con menos minutos.',evidenceIds:['E1'],goalEvidenceId:'E1'},
    ],
  }));
  assert.deepEqual(draft.observations,[
    {text:'Amistosos: Dani aportó con menos minutos. (Dani: 1 gol registrado.)',evidenceIds:['E1']},
    {text:'Liga EA: Dani participó en la circulación. (Dani: 0 goles registrados.)',evidenceIds:['E2']},
  ]);
});

test('rejects unsupported goal references and does not infer a zero from missing data or a different role', async () => {
  const partial = {...acrossModes,current:[...acrossModes.current,
    {...acrossModes.current[1],matchId:'friendly-2',position:'defender',goals:null}
  ]};
  for (const [fixture,goalEvidenceId] of [[acrossModes,'E2'],[partial,'E1']]) {
    await assert.rejects(requestChronicleDraft(fixture,due,async () => ({
      headline:'Dos señales',
      observations:[{scope:'friendlyMatch',text:'P1 movió el balón.',evidenceIds:['E1'],goalEvidenceId}],
    })),/Invalid chronicle draft/);
  }
});

test('sums only measured appearances of the same player and mode across roles', async () => {
  const switched = {...acrossModes,current:[...acrossModes.current,
    {...acrossModes.current[1],matchId:'friendly-2',position:'defender',goals:2},
    {...acrossModes.current[1],playerKey:'other-player',goals:4,displayName:'Mar'}
  ]};
  const {draft} = await requestChronicleDraft(switched,due,async () => ({
    headline:'El aporte de P1',
    observations:[{scope:'friendlyMatch',text:'P1 participó en la circulación.',evidenceIds:['E1'],goalEvidenceId:'E1'}],
  }));
  assert.match(draft.observations[0].text,/Dani: 3 goles registrados/);
});

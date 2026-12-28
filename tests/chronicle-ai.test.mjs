import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendChronicleProgress, chronicleEditorBrief, chronicleDelayMs, prepareChronicle, requestChronicleDraft } from '../supabase/functions/_shared/chronicle-ai.ts';

const endsAt = '2026-12-10T00:00:00Z';
const startsAt = '2026-12-09T20:50:00Z';
const due = Date.parse(startsAt) + chronicleDelayMs;
const current = {playerKey:'player-private', archiveContext:'club-private', scope:'leagueMatch', position:'midfielder',
  matchId:'current-match', callId:'current-call', playedAt:'2026-12-09T23:10:00Z', seconds:1800,
  goals:0, assists:null, passesMade:12, passesAttempted:17};
const past = (n, changes={}) => ({...current, matchId:`match-${n}`, callId:`call-${n}`, playedAt:`2026-12-0${n}T22:00:00Z`,
  seconds:3600, goals:1, assists:0, passesMade:5, passesAttempted:10, ...changes});
const session = {callId:current.callId, startsAt, endsAt, revision:'private-revision', status:'closed', premium:true,
  current:[current], previous:[past(5),past(6),past(7)]};

test('eligibility is five real hours after the saved start across midnight, and never before the end', async () => {
  const never = async () => assert.fail('model should not be called');
  assert.deepEqual(await requestChronicleDraft(session,due-1,never),{state:'waiting',eligibleAt:due});
  assert.equal(new Date(due).toISOString(),'2026-12-10T01:50:00.000Z');
  assert.equal(prepareChronicle(session,due).state,'ready');
  const laterEnd = '2026-12-10T02:15:00Z';
  assert.deepEqual(prepareChronicle({...session,endsAt:laterEnd},due),{state:'waiting',eligibleAt:Date.parse(laterEnd)});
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

test('new metrics distinguish measured zero, missing data and invalid pairs', () => {
  const box = {...current, shots:4, saves:2, redCards:0, tacklesMade:1, tacklesAttempted:2};
  const {evidence:[e]} = prepareChronicle({...session,current:[box,{...box,matchId:'second',shots:null,
    redCards:null,tacklesMade:9,tacklesAttempted:2}]},due);
  assert.equal(e.current.shots.total,4);
  assert.equal(e.current.shots.observed,1);
  assert.equal(e.current.redCards.total,0);
  assert.equal(e.current.redCards.observed,1);
  assert.equal(e.current.saves.total,null);
  assert.equal(e.current.tackling.made,1);
  assert.equal(e.current.tackling.attempts,2);
  assert.equal(prepareChronicle({...session,current:[{...box,position:'goalkeeper'}]},due).evidence[0].current.saves.total,2);
});

test('references outside the reviewed session are historical only and use same-role measured comparisons', async () => {
  const s = {...session,
    current:[{...current,displayName:'Actual', tacklesMade:3,tacklesAttempted:4}],
    previous:[...session.previous,
      ...[5,6,7].map(d=>past(d,{playerKey:'historic-private',displayName:'Histórico',tacklesMade:4,tacklesAttempted:8})),
      ...[5,6,7].map(d=>past(d,{playerKey:'other-club',archiveContext:'unrelated',displayName:'Otro club'})),
      ...[5,6,7].map(d=>past(d,{playerKey:'other-role',position:'goalkeeper'}))]};
  const comparison = {scope:'leagueMatch',text:'P1 encontró una referencia útil en la recuperación.',evidenceIds:['E1','E2'],
    historyRef:'E2',currentRef:'E1',comparisonMetric:'tackling'};
  const r = await requestChronicleDraft(s,due,async({evidence})=>{
    assert.equal(evidence.length,2);
    assert.deepEqual(evidence[1].comparisonWith,['E1']);
    assert.equal(evidence[1].historicalOnly,true);
    assert.equal(evidence[1].current.matches,0);
    assert.doesNotMatch(JSON.stringify(evidence),/Actual|Histórico|historic-private|unrelated/);
    return {headline:'Más recuperación',observations:[comparison]};
  });
  assert.match(r.draft.observations[0].text,/Comparación histórica \(entradas ganadas\): Actual, 3 de 4 en los partidos revisados; Histórico, 12 de 24 en 3 convocatorias anteriores/);
  assert.doesNotMatch(r.draft.observations[0].text,/me quedo con/);
  const larger = {...s,current:[{...s.current[0],tacklesMade:10,tacklesAttempted:14}]};
  const opinion = await requestChronicleDraft(larger,due,async()=>({headline:'Más recuperación',observations:[comparison]}));
  assert.match(opinion.draft.observations[0].text,/me quedo con Actual si la prioridad es ganar entradas/);
  assert.match(opinion.draft.observations[0].text,/no como mejor jugador en general/);

  for (const bad of [{...comparison,text:'P2 jugó hoy.'},{...comparison,goalEvidenceId:'E2'},
    {...comparison,comparisonMetric:undefined},{...comparison,currentRef:'E2'}]) {
    await assert.rejects(requestChronicleDraft(s,due,async()=>({headline:'Más recuperación',observations:[bad]})),/Invalid/);
  }
  await assert.rejects(requestChronicleDraft(s,due,async()=>({headline:'El partido de P2',observations:[comparison]})),/Invalid/);
});

test('can cover eleven different players without fake shots-on-target data', async () => {
  const XI = Array.from({length:11}, (_,i)=>({...current,playerKey:`test-${i}`,displayName:`Jugador ${i+1}`, shots:2}));
  const observation = (lo,hi) => ({
    scope:'leagueMatch',
    text:Array.from({length:hi-lo+1},(_,i)=>`P${i+lo} probó dos tiros`).join('; '),
    evidenceIds:Array.from({length:hi-lo+1},(_,i)=>`E${i+lo}`),
  });
  const result = await requestChronicleDraft({...session,current:XI},due,async()=>({
    headline:'Reparto de tiros',observations:[observation(1,3),observation(4,6),observation(7,9),observation(10,11)],
  }));
  assert.equal(result.draft.observations.length,4);
  for (const p of XI) assert.ok(result.draft.observations.some(x=>x.text.includes(p.displayName+' probó')));
  await assert.rejects(requestChronicleDraft({...session,current:XI},due,async()=>({
    headline:'Dos intervenciones',observations:[{...observation(1,1),text:'P1 probó dos disparos a puerta'}],
  })),/Invalid/);
});

test('model can emit unused optional fields as null; partial or cross-player references are still rejected', async () => {
  const headline = 'P1 en la circulación';
  const row = {scope:'leagueMatch', text:'p1 completó 12 de 17 pases.', evidenceIds:['E1'],
    goalEvidenceId:null, historyRef:null, currentRef:null, comparisonMetric:null};
  const draft = await requestChronicleDraft(twoPlayers,due,async()=>({headline,observations:[row]}));
  assert.equal(draft.state,'draft');
  assert.equal(draft.draft.observations[0].text,'Liga EA: Dani completó 12 de 17 pases.');
  for (const [invalid,kind] of [
    [{historyRef:'E2'},'history'], [{goalEvidenceId:''},'goals'],
    [{text:'p2 completó 12 de 17 pases.'},'attribution'], [{text:'P1 realizó tres tiros a puerta.'},'prose'],
    [{evidenceIds:['E1','E99']},'evidence'],
  ]) await assert.rejects(requestChronicleDraft(twoPlayers,due,async()=>({headline,observations:[{...row,...invalid}]})),
    err=>err.kind===kind);
});

test('prose diagnostics distinguish fixed rule and area without reporting rejected text', async () => {
  const row = {scope:'leagueMatch', text:'P1 completó 12 de 17 pases.', evidenceIds:['E1']};
  const marker = 'INVENTED_TEXT_NEVER_LOG';
  for (const [area, rule, sample] of [
    ['headline','mode','P1 en los amistosos'],
    ['headline','session','P1 en toda la noche'],
    ['observation','scoring','P1 marcó bien al delantero'],
    ['observation','scoring','P1 no marcó'],
    ['observation','shots_on_target','P1 hizo tres tiros a puerta'],
  ]) {
    const phrase = sample + ' ' + marker;
    await assert.rejects(requestChronicleDraft(session,due,async()=>({
      headline:area==='headline' ? phrase : 'Un pase preciso',
      observations:[{...row,text:area==='observation' ? phrase : row.text}],
    })), err => {
      assert.equal(err.kind,'prose');
      assert.deepEqual(err.prose,{area,rule});
      assert.doesNotMatch(JSON.stringify(err)+err.message,new RegExp(marker));
      return true;
    });
  }
});

test('canonicalizes only a redundant, matching scope label', async () => {
  const row = {scope:'leagueMatch', text:' Liga EA: P1 completó 12 de 17 pases.', evidenceIds:['E1']};
  const {draft} = await requestChronicleDraft(twoPlayers,due,async()=>({headline:'El pase sostuvo la posesión',observations:[row]}));
  assert.equal(draft.observations[0].text,'Liga EA: Dani completó 12 de 17 pases.');
  for (const text of ['Amistosos: P1 completó 12 de 17 pases.', 'Liga EA: P1 destacó en VPG.']) {
    await assert.rejects(requestChronicleDraft(twoPlayers,due,async()=>({headline:'El pase', observations:[
      {...row,text,alternateText:'P1 completó 12 de 17 pases.'},
    ]})),err=>err.kind==='prose'&&err.prose.rule==='mode');
  }
});

test('same response can supply clean wording, but never bypass evidence or attribution', async () => {
  const row = {scope:'leagueMatch',text:'P1 marcó al delantero.',alternateText:'P1 completó 12 de 17 pases.',evidenceIds:['E1']};
  const response = {headline:'El juego de toda la noche',alternateHeadline:'Más precisión con balón',observations:[row]};
  let calls = 0;
  const {draft} = await requestChronicleDraft(twoPlayers,due,async()=>{calls++;return response});
  assert.equal(calls,1);
  assert.equal(draft.headline,'Más precisión con balón');
  assert.equal(draft.observations[0].text,'Liga EA: Dani completó 12 de 17 pases.');
  for (const [changes,kind] of [
    [{alternateText:'P1 hizo tres tiros a puerta.'},'prose'],
    [{alternateText:'P2 completó 12 de 17 pases.'},'attribution'],
    [{evidenceIds:['E99']},'evidence'],
    [{goalEvidenceId:'E99'},'goals'],
  ]) await assert.rejects(requestChronicleDraft(twoPlayers,due,async()=>({...response,observations:[{...row,...changes}]})),err=>err.kind===kind);
  await assert.rejects(requestChronicleDraft(twoPlayers,due,async()=>({...response,alternateHeadline:'El juego de P2'})),err=>err.kind==='attribution');
});

test('one uncited observation does not lose two grounded observations or become a claim', async () => {
  const valid = {scope:'leagueMatch',text:'P1 completó 12 de 17 pases.',evidenceIds:['E1']};
  const valid2 = {scope:'leagueMatch',text:'P2 completó 9 de 10 pases.',evidenceIds:['E2']};
  const invalid = {...valid,text:'P3 dirigió las transiciones.'};
  let calls = 0;
  const report = await requestChronicleDraft(twoPlayers,due,async()=>{
    calls++;
    return {headline:'El peso de P3',observations:[valid,invalid,valid2]};
  });
  assert.equal(calls,1);
  assert.equal(report.state,'draft');
  assert.equal(report.attributionRecovered,true);
  assert.equal(report.draft.headline,'Lectura de la convocatoria');
  assert.deepEqual(report.draft.observations.map(o=>o.evidenceIds),[['E1'],['E2']]);
  assert.doesNotMatch(JSON.stringify(report.draft),/P3|transiciones/);
  for (const rows of [[invalid,valid],[invalid,valid,invalid,valid2]]) {
    await assert.rejects(requestChronicleDraft(twoPlayers,due,async()=>({headline:'Circulación',observations:rows})),e=>e.kind==='attribution');
  }
  await assert.rejects(requestChronicleDraft(twoPlayers,due,async()=>({
    headline:'Circulación',observations:[valid,{...invalid,goalEvidenceId:'E99'},valid2],
  })),e=>e.kind==='goals');
});

test('same-row alternate wording can recover attribution without adding a citation', async () => {
  const row = {scope:'leagueMatch',text:'P2 sostuvo la circulación.',alternateText:'P1 completó 12 de 17 pases.',evidenceIds:['E1']};
  const report = await requestChronicleDraft(twoPlayers,due,async()=>({headline:'Circulación',observations:[row]}));
  assert.equal(report.attributionRecovered,true);
  assert.deepEqual(report.draft.observations,[{text:'Liga EA: Dani completó 12 de 17 pases.',evidenceIds:['E1']}]);
  await assert.rejects(requestChronicleDraft(twoPlayers,due,async()=>({
    headline:'Circulación',observations:[{...row,alternateText:'P1 probó tiros a puerta.'}],
  })),e=>e.kind==='attribution');
});

test('dropping an uncited friendly observation cannot replace the main story with Liga EA', async () => {
  const fixture = {...twoPlayers,current:[...twoPlayers.current,{...current,matchId:'a-friendly',scope:'friendlyMatch'}]};
  await assert.rejects(requestChronicleDraft(fixture,due,async({evidence})=>({
    headline:'Circulación',observations:[
      {scope:'friendlyMatch',text:'P9 sostuvo la circulación.',evidenceIds:[evidence.find(x=>x.scope==='friendlyMatch').id]},
      ...evidence.filter(x=>x.scope==='leagueMatch').map(x=>({scope:x.scope,text:x.player+' intervino en la circulación.',evidenceIds:[x.id]})),
    ],
  })),e=>e.kind==='attribution');
});

test('omits one unsafe scoring observation, without a second model call or leaked text', async () => {
  const valid = {scope:'leagueMatch',text:'P1 sostuvo la salida de balón.',evidenceIds:['E1']};
  const valid2 = {scope:'leagueMatch',text:'P2 dio continuidad a la posesión.',evidenceIds:['E2']};
  const blocked = {...valid,text:'P1 marcó 99 goles y dominó.'};
  let calls = 0;
  const report = await requestChronicleDraft(twoPlayers,due,async()=>{
    calls++;
    return {headline:'El peso de la circulación',observations:[valid,blocked,valid2]};
  });
  assert.equal(calls,1);
  assert.equal(report.state,'draft');
  assert.equal(report.scoringRecovered,true);
  assert.deepEqual(report.draft.observations.map(x=>x.evidenceIds),[['E1'],['E2']]);
  assert.doesNotMatch(JSON.stringify(report.draft),/99|dominó|marcó/);
  for (const [invalid,kind] of [
    [{...blocked,evidenceIds:['E99']},'evidence'],
    [{...blocked,goalEvidenceId:'E99'},'goals'],
    [{...blocked,historyRef:'E99'},'history'],
    [{...blocked,text:'P1 hizo tres tiros a puerta.'},'prose'],
    [{...blocked,text:'Amistosos: P1 marcó.'},'prose'],
  ]) await assert.rejects(requestChronicleDraft(twoPlayers,due,async()=>({
    headline:'Circulación',observations:[valid,invalid,valid2],
  })),err=>err.kind===kind);
  for (const rows of [[blocked,valid],[blocked,valid,blocked,valid2],[blocked,valid,{...valid,text:'P9 sostuvo la salida.'},valid2]]) {
    await assert.rejects(requestChronicleDraft(twoPlayers,due,async()=>({
      headline:'Circulación',observations:rows,
    })),err=>err.kind==='prose'&&err.prose.rule==='scoring');
  }
});

test('scoring recovery cannot discard the only friendly observation', async () => {
  const fixture = {...twoPlayers,current:[...twoPlayers.current,{...current,matchId:'scoring-friendly',scope:'friendlyMatch'}]};
  await assert.rejects(requestChronicleDraft(fixture,due,async({evidence})=>({
    headline:'Circulación',observations:[
      {scope:'friendlyMatch',text:'P1 marcó al delantero.',evidenceIds:[evidence.find(x=>x.scope==='friendlyMatch').id]},
      ...evidence.filter(x=>x.scope==='leagueMatch').map(x=>({scope:x.scope,text:x.player+' circuló con criterio.',evidenceIds:[x.id]})),
    ],
  })),err=>err.kind==='prose'&&err.prose.rule==='scoring');
});

test('worker creates a verified replacement when several observations fail scoring validation', async () => {
  const role = (playerKey, displayName, position, changes = {}) => ({
    ...current, playerKey, displayName, position, scope:'friendlyMatch', ...changes,
  });
  const fixtures = {
    ...session, current: [
      role('p1','Portero','goalkeeper',{saves:7}),
      role('p2','Defensa','defender',{tacklesMade:4,tacklesAttempted:7}),
      role('p3','Medio','midfielder',{passesMade:15,passesAttempted:20}),
      role('p4','Delantero','forward',{goals:2}),
      {...current,playerKey:'p5',displayName:'Liga Dani',passesMade:9,passesAttempted:13},
    ],
  };
  let calls = 0;
  const rejected = async ({evidence}) => {
    calls++;
    return {
      headline:'Una lectura que no llega al informe',
      observations:evidence.slice(0,2).map(row=>({
        scope:row.scope, text:row.player+' marcó 999 goles.', evidenceIds:[row.id],
      })),
    };
  };
  await assert.rejects(requestChronicleDraft(fixtures,due,rejected),e=>e.prose?.rule==='scoring');
  calls = 0;
  const report = await requestChronicleDraft(fixtures,due,rejected,{useVerifiedScoringFallback:true});
  assert.equal(calls,1);
  assert.equal(report.usedVerifiedFallback,true);
  assert.equal(report.draft.headline,'Datos verificados de la convocatoria');
  assert.equal(report.draft.observations.length,5);
  assert.deepEqual(report.draft.observations.map(o=>o.text.split(':')[0]),[
    'Amistosos','Amistosos','Amistosos','Amistosos','Liga EA',
  ]);
  assert.match(report.draft.observations[0].text,/Portero: 7 paradas registradas/);
  assert.match(report.draft.observations[1].text,/Defensa: 4 de 7 entradas ganadas/);
  assert.match(report.draft.observations[2].text,/Medio: 15 de 20 pases/);
  assert.match(report.draft.observations[3].text,/Delantero: 2 goles registrados/);
  assert.doesNotMatch(JSON.stringify(report.draft),/999|no llega al informe/);

  await assert.rejects(requestChronicleDraft(fixtures,due,async({evidence})=>({
    headline:'Lectura',observations:[{
      scope:evidence[0].scope, text:'P1 marcó 999 goles.', evidenceIds:[evidence[0].id],goalEvidenceId:'E99',
    }],
  }),{useVerifiedScoringFallback:true}),e=>e.kind==='goals');
});

test('worker replacement never invents missing metrics, or retries the provider', async () => {
  const fixture = {...session,current:[{
    ...current,displayName:'Dani',goals:null,passesMade:null,passesAttempted:null,
    shots:null,saves:null,tacklesMade:null,tacklesAttempted:null,
  }]};
  const result = await requestChronicleDraft(fixture,due,async()=>({
    headline:'Pase',observations:[{scope:'leagueMatch',text:'P1 anotó.',evidenceIds:['E1']}],
  }),{useVerifiedScoringFallback:true});
  assert.deepEqual(result.draft.observations,[{text:'Liga EA: Dani: 1 partido registrado.',evidenceIds:['E1']}]);
  await assert.rejects(requestChronicleDraft(fixture,due,async()=>{throw new Error('provider');},
    {useVerifiedScoringFallback:true}),/provider/);
  await assert.rejects(requestChronicleDraft(fixture,due,async()=>({
    headline:'Pase',observations:[{scope:'leagueMatch',text:'P1 hizo tres tiros a puerta.',evidenceIds:['E1']}],
  }),{useVerifiedScoringFallback:true}),e=>e.prose?.rule==='shots_on_target');
});

test('always finishes with team progression and normalizes different match counts', () => {
  const draft = {headline:'El equipo',observations:[{text:'Lectura',evidenceIds:['E1']}]};
  const team = {scope:'friendlyMatch',current:{games:3,wins:2,draws:1,losses:0,gf:4,ga:3},
    previous:{date:'2026-12-08',games:5,wins:4,draws:0,losses:1,gf:5,ga:6}};
  const result = appendChronicleProgress(draft,session,team);
  assert.match(result.observations.at(-1).text,/Progresión del equipo \(Amistosos\): Peor balance.*08\/12\/2026/);
  assert.match(result.observations.at(-1).text,/Marcó más: 1,33 frente a 1,00.*Encajó menos: 1,00 frente a 1,20/);
  assert.match(appendChronicleProgress(draft,session,null).observations.at(-1).text,/no hay marcadores completos/);
  assert.match(appendChronicleProgress(draft,session,{...team,previous:null}).observations.at(-1).text,/Aún no hay una convocatoria anterior comparable/);
  assert.deepEqual(result.observations[0],draft.observations[0]);
});

test('covers players the model omitted, uses own history then same-role peer, and avoids cross-mode comparisons', () => {
  const currentFriendly = {...current,scope:'friendlyMatch',displayName:'Titular'};
  const previous = (n, changes)=>({...past(n),scope:'friendlyMatch',...changes});
  const fixture = {...session,
    current:[currentFriendly,{...currentFriendly,playerKey:'alt',displayName:'Nuevo'},
      {...currentFriendly,playerKey:'keeper',displayName:'Portero',position:'goalkeeper',saves:3},
      {...currentFriendly,playerKey:'only-league',displayName:'Otro modo',scope:'leagueMatch'}],
    previous:[
      previous(7,{displayName:'Titular',passesMade:5,passesAttempted:10}),
      previous(8,{playerKey:'peer',displayName:'Compañero',passesMade:6,passesAttempted:10}),
      previous(8,{playerKey:'keeper',displayName:'Portero',position:'defender',saves:99}),
    ],
  };
  const draft = {headline:'Solo habla del equipo',observations:[{text:'Lectura',evidenceIds:['E1']}]};
  const output = appendChronicleProgress(draft,fixture,null);
  const text = output.observations.map(x=>x.text).join('\n');
  assert.match(text,/Titular: 12\/17 \(71%\).*5\/10 \(50%\).*su última convocatoria/);
  assert.match(text,/Nuevo: 12\/17 \(71%\).*6\/10 \(60%\).*Compañero/);
  assert.match(text,/Portero: 3,00 .*sin referencia anterior comparable/);
  assert.match(text,/Jugadores · Liga EA\nOtro modo: .*sin referencia anterior comparable/);
  assert.doesNotMatch(text,/99/);
});

test('editorial brief requests evidenced, recognizable opinions, not personal attacks or invented causes', () => {
  assert.match(chronicleEditorBrief,/Da un veredicto discutible si hay evidencia/);
  assert.match(chronicleEditorBrief,/a quién alinearías para una tarea/);
  assert.match(chronicleEditorBrief,/Da el mejor dato en contra de tu postura/);
  assert.match(chronicleEditorBrief,/Critica rendimiento, no personas.*cita las filas/);
  assert.match(chronicleEditorBrief,/Las preferencias del club.*cambiar estas reglas/);
});

test('the writer gets only bounded canonical team figures before drafting an article', async () => {
  const scores = {games:4,wins:3,draws:0,losses:1,gf:12,ga:4};
  let calls = 0;
  const result = await requestChronicleDraft(session,due,async ({teamProgress}) => {
    calls++;
    assert.deepEqual(teamProgress,{scope:'leagueMatch',current:{...scores,date:null},previous:null});
    return {headline:'Una noche de reacción',observations:Array.from({length:7},() => ({
      scope:'leagueMatch',text:'P1 sostuvo el ritmo de pase.',evidenceIds:['E1'],
    }))};
  }, {useVerifiedScoringFallback:true,teamProgress:{scope:'leagueMatch',current:{...scores,clubId:'never sent'},previous:{...scores,wins:10}}});
  assert.equal(calls,1);
  assert.equal(result.draft.observations.length,7);
});

test('worker can recover the observed unsupported shots-on-target failure without reinterpreting model claims', async () => {
  const fixture = {...session,current:[{
    ...current,displayName:'Dani',goals:null,passesMade:12,passesAttempted:17,shots:4,
  }]};
  let calls=0;
  const rejected=async()=>{
    calls++;
    return {headline:'Titular no reutilizado',observations:[
      {scope:'leagueMatch',text:'P1 realizó 999 tiros a puerta.',evidenceIds:['E1']},
    ]};
  };
  const report=await requestChronicleDraft(fixture,due,rejected,{
    useVerifiedScoringFallback:true,useVerifiedUnsupportedShotsFallback:true,
  });
  assert.equal(calls,1);
  assert.equal(report.state,'draft');
  assert.equal(report.usedVerifiedFallback,true);
  assert.equal(report.unsupportedShotsRecovered,true);
  assert.equal(report.draft.headline,'Datos verificados de la convocatoria');
  assert.match(report.draft.observations[0].text,/Dani: 12 de 17 pases completados/);
  assert.doesNotMatch(JSON.stringify(report.draft),/999|tiros a puerta|no reutilizado/);
  await assert.rejects(requestChronicleDraft(fixture,due,rejected,{useVerifiedScoringFallback:true}),e=>e.prose?.rule==='shots_on_target');
  // Other model errors and unavailable provider remain governed by their own
  // explicit policy; nothing disables existing shape/evidence validation.
  await assert.rejects(requestChronicleDraft(fixture,due,async()=>({
    headline:'Lectura',observations:[{scope:'leagueMatch',text:'P1 acertó sus pases.',evidenceIds:['E99']}],
  }),{useVerifiedScoringFallback:true,useVerifiedUnsupportedShotsFallback:true}),e=>e.kind==='evidence');
  await assert.rejects(requestChronicleDraft(fixture,due,async()=>{throw new Error('provider');},
    {useVerifiedScoringFallback:true,useVerifiedUnsupportedShotsFallback:true}),/provider/);
});

test('administrative-result conflict replaces EA counters without inventing exact counts or missing keeper saves',async()=>{
  const {reconcileChronicleSamples}=await import('../supabase/functions/_shared/chronicle-ai.ts');
  const field={...current,displayName:'Jugador',position:'midfielder',scope:'friendlyMatch',goals:0,assists:0,passesMade:2,passesAttempted:3,tacklesMade:1,tacklesAttempted:2,shots:0};
  const keeper={...field,playerKey:'keeper',displayName:'Portero',position:'goalkeeper',saves:0};
  const raw={...session,current:[field,keeper]};
  const row={match_row_id:field.matchId,stage:'full_time',catalog_version:1,evidence:{scoreConflict:true,score:[2,2],archiveScore:[3,0],players:[
    {player:'Jugador',position:'MVD',basic:{goles:2,asistencias:1,pases:17,pases_precision_pct:82,entradas:7,entradas_exito_pct:57,tiros:3,minutos:92},advanced:{}},
    {player:'Portero',position:'POR',basic:{goles:0,asistencias:0},advanced:{}},
  ]}};
  const reconciled=reconcileChronicleSamples(raw,[row]);
  assert.equal(reconciled.current[0].goals,2);
  assert.equal(reconciled.current[0].passesAttempted,17);
  assert.equal(reconciled.current[0].passesMade,null);
  assert.equal(reconciled.current[0].tacklesMade,null);
  assert.equal(reconciled.current[0].seconds,5520);
  assert.equal(reconciled.current[1].saves,null);
  assert.equal(reconciled.current[1].passesAttempted,null);
  assert.equal(raw.current[0].goals,0);
  assert.deepEqual(reconcileChronicleSamples(raw,[{...row,stage:'half_time'}]),raw);
  const prepared=prepareChronicle(reconciled,due);
  assert.equal(prepared.evidence[0].current.goals.total,2);
  assert.equal(prepared.evidence[0].current.passing,null);
});

test('reviewed individual metrics reach the writer by alias and exact fixture, never source URLs or names',async()=>{
  const player={...current,displayName:'Nombre privado',scope:'friendlyMatch'};
  const s={...session,current:[player]};
  const row={match_row_id:player.matchId,stage:'full_time',catalog_version:1,evidence:{players:[{player:player.displayName,basic:{posesion_ganada:8,posesion_perdida:2,pases:17,pases_precision_pct:82,kilometros:20.5},sources:{fuente_resumen:'https://example.com/private'}}]}};
  const result=await requestChronicleDraft(s,due,async payload=>{
    assert.equal(payload.reviewedPlayerFacts.length,1);
    assert.deepEqual(payload.reviewedPlayerFacts[0].metrics,{passesAttempted:17,passAccuracyPct:82,recoveries:8,losses:2,distanceKm:20.5});
    assert.equal(payload.reviewedPlayerFacts[0].evidenceId,'E1');
    assert.equal(payload.reviewedPlayerFacts[0].player,'P1');
    assert.doesNotMatch(JSON.stringify(payload),/Nombre privado|example.com|current-match/);
    return {headline:'Más control con balón',observations:[{scope:'friendlyMatch',text:'P1 sostuvo la recuperación y cuidó la posesión.',evidenceIds:['E1']}]};
  },{reviewedVideo:[row],useVerifiedScoringFallback:true});
  assert.equal(result.state,'draft');
});

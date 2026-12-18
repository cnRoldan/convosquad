import { Buffer } from 'node:buffer';
import test from 'node:test';
import assert from 'node:assert/strict';
import { chronicleModel, workersAiChronicle } from '../supabase/functions/_shared/chronicle-workers-ai.ts';

const config = { mode: 'workers-free', token: 'test-token', accountId: '0123456789abcdef0123456789abcdef' };
const input = { editorBrief: 'Interpreta las observaciones verificadas', evidence: [{id:'E1', player:'P1'}] };
const draft = { headline: 'Un cambio con matices', observations: [{scope:'friendlyMatch', text:'Lectura de prueba', evidenceIds:['E1']}] };

test('only the pinned model is called, with a bounded JSON request and no identifying context', async () => {
  const output = await workersAiChronicle(config, async (url, opts) => {
    assert.equal(url,`https://api.cloudflare.com/client/v4/accounts/${config.accountId}/ai/v1/chat/completions`);
    assert.equal(opts.redirect,'error');
    const request = JSON.parse(opts.body);
    assert.equal(request.model,chronicleModel);
    assert.equal(request.store,false);
    assert.equal(request.max_completion_tokens,1600);
    assert.equal(request.response_format.type,'json_schema');
    const observation = request.response_format.json_schema.schema.properties.observations.items;
    assert.ok(observation.required.includes('scope'));
    assert.deepEqual(observation.properties.scope.enum, ['friendlyMatch', 'leagueMatch', 'playoffMatch']);
    assert.deepEqual(JSON.parse(request.messages[1].content),{ evidence:input.evidence });
    return Response.json({ choices:[{finish_reason:'stop',message:{content:JSON.stringify(draft)}}] });
  })(input);
  assert.deepEqual(output,draft);
});

test('missing Free opt-in prevents a request; quota exhaustion makes one request with no fallback', async () => {
  await assert.rejects(workersAiChronicle({...config, mode:'paid'}, () => assert.fail('requested'))(input),{kind:'paused'});
  for (const [status, code, kind] of [[429,3036,'quota'],[429,3040,'capacity'],[429,123,'unavailable'],[410,5028,'model_unavailable'],[404,3042,'model_unavailable']]) {
    let calls=0;
    await assert.rejects(workersAiChronicle(config, async () => {
      calls++;
      return Response.json({errors:[{code}]},{status});
    })(input),{kind});
    assert.equal(calls,1);
  }
  await assert.rejects(workersAiChronicle(config, async () => Response.json({
    choices:[{finish_reason:'stop',message:{content:'unstructured reply'}}],
  }))(input),{kind:'invalid'});
});

test('rejects a truncated or non-chat response and accepts documented gateway error shapes only for classification', async () => {
  for (const data of [{ choices:[{finish_reason:'length',message:{content:JSON.stringify(draft)}}] },
    { result:{response:JSON.stringify(draft)} }]) {
    await assert.rejects(workersAiChronicle(config, async () => Response.json(data))(input),{kind:'invalid'});
  }
  await assert.rejects(workersAiChronicle(config, async () => Response.json({
    error:{code:'3036'},
  },{status:429}))(input),{kind:'quota'});
});

test('club instructions are separate from the factual and safety brief', async () => {
  const editorialNotes='Sé más directo con las pérdidas del mediocentro.';
  await workersAiChronicle(config, async (_, opts) => {
    const {messages}=JSON.parse(opts.body);
    assert.deepEqual(messages[0],{role:'system',content:input.editorBrief});
    assert.deepEqual(JSON.parse(messages[1].content),{evidence:input.evidence, editorialPreferences:editorialNotes});
    return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(draft)}}]});
  })({...input,editorialNotes});
});

test('full match nights fit the unchanged byte budget without dropping any cited row or metric', async () => {
  const { prepareChronicle, requestChronicleDraft } = await import('../supabase/functions/_shared/chronicle-ai.ts');
  const currentCall = 'c0';
  const endsAt = '2026-12-10T00:00:00Z';
  const startsAt = '2026-12-09T21:00:00Z';
  const now = Date.parse(startsAt) + 5 * 60 * 60 * 1000;
  const matches = [
    ['leagueMatch','midfielder'], ['friendlyMatch','midfielder'], ['playoffMatch','midfielder'],
    ['leagueMatch','defender'], ['friendlyMatch','forward'],
  ];
  const sample = (match, player, day) => ({
    playerKey: `fixture-player-${player}`, displayName: `Ficticio ${player}`, archiveContext: 'fictional-club',
    matchId: `m-${day}-${match}`, callId: `c${day}`,
    playedAt: day === 0 ? '2026-12-09T22:00:00Z' : `2026-12-0${day}T22:00:00Z`,
    scope: matches[match][0], position: matches[match][1], seconds: 2000 + player,
    goals: player % 2, assists: player === 0 ? null : 1, shots:2, redCards:0, tacklesMade:2, tacklesAttempted:3, saves:0,
    passesMade: player === 0 && day === 0 ? null : 9, passesAttempted: player === 0 && day === 0 ? null : 10,
  });
  const fixtures = count => matches.slice(0, count).flatMap((_, match) => Array.from({length:11}, (_, p) => [match,p]));
  for (const count of [4,5]) {
    const rows = fixtures(count);
    const session = {
      callId: currentCall, startsAt, endsAt, revision: 'fictitious-revision', status: 'closed', premium: true,
      current: rows.map(([m,p]) => sample(m,p,0)),
      previous: [1,2,3,4,5].flatMap(day => rows.map(([m,p]) => sample(m,p,day))),
      editorialNotes: 'á'.repeat(600),
    };
    const {evidence} = prepareChronicle(session,now);
    assert.equal(evidence.length,count*11);
    assert.equal(evidence[0].baseline.sessions,5);
    const write = workersAiChronicle(config, async (_, {body}) => {
      assert.ok(Buffer.byteLength(body,'utf8') <= 24576);
      assert.doesNotMatch(body,/fixture-player|fictional-club|Ficticio/);
      const data = JSON.parse(JSON.parse(body).messages[1].content);
      assert.equal(data.editorialPreferences, session.editorialNotes);
      assert.deepEqual(decodeEvidence(data), evidence);
      const last = evidence.at(-1);
      return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({
        headline: 'Un cambio con matices', observations: [{scope:last.scope, text:`${last.player} completó 9 de 10 pases.`, evidenceIds:[last.id]}],
      })}}]});
    });
    const output = await requestChronicleDraft(session,now,write);
    assert.equal(output.state,'draft');
    assert.match(output.draft.observations[0].text,/Ficticio 10/);
  }
});

function decodeEvidence({columns, evidence, format}) {
  assert.equal(format, 'chronicle-table-v1');
  const obj = (keys, row) => Object.fromEntries(keys.map((k,i) => [k,row[i]]));
  const readSample = row => {
    if (row === null) return null;
    const s = obj(columns.sample,row);
    for (const k of ['goals','assists','shots','saves','redCards']) s[k] = obj(columns.goalsAndAssists,s[k]);
    for (const k of ['passing','tackling']) s[k] = s[k] === null ? null : obj(columns.passing,s[k]);
    return s;
  };
  return evidence.map(row => {
    const e = obj(columns.evidence,row);
    if (e.historicalOnly === null) delete e.historicalOnly;
    if (e.comparisonWith === null) delete e.comparisonWith;
    return {...e,current:readSample(e.current),baseline:readSample(e.baseline)};
  });
}

test('oversized even after compaction fails locally, not as provider quota or bad output', async () => {
  const write = workersAiChronicle(config, () => assert.fail('requested'));
  await assert.rejects(write({...input, editorBrief: 'á'.repeat(12_300), evidence:[]}), {kind:'input_too_large'});
});

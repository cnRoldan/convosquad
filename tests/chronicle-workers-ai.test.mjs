import test from 'node:test';
import assert from 'node:assert/strict';
import { chronicleModel, workersAiChronicle } from '../supabase/functions/_shared/chronicle-workers-ai.ts';

const config = { mode: 'workers-free', token: 'test-token', accountId: '0123456789abcdef0123456789abcdef' };
const input = { editorBrief: 'Interpreta las observaciones verificadas', evidence: [{id:'E1', player:'P1'}] };
const draft = { headline: 'Un cambio con matices', observations: [{text:'Lectura de prueba', evidenceIds:['E1']}] };

test('only the pinned model is called, with a bounded JSON request and no identifying context', async () => {
  const output = await workersAiChronicle(config, async (url, opts) => {
    assert.equal(url,`https://api.cloudflare.com/client/v4/accounts/${config.accountId}/ai/v1/chat/completions`);
    assert.equal(opts.redirect,'error');
    const request = JSON.parse(opts.body);
    assert.equal(request.model,chronicleModel);
    assert.equal(request.store,false);
    assert.equal(request.max_completion_tokens,500);
    assert.equal(request.response_format.type,'json_schema');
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

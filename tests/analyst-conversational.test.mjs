import test from 'node:test';
import assert from 'node:assert/strict';
import {analystEvidence,analystProviderRequest,callAnalystProvider,parseAnalystRequest,pilotClub,renderAnalystReply} from '../supabase/functions/_shared/analyst-ai.ts';
import {answerMatchChat} from '../src/features/analyst/match-chat.ts';
const input={clubId:pilotClub,question:'¿Qué jugador creó más ocasiones?',thread:[],scope:{matchIds:['123'],phase:'final',names:[],historical:false,story:false}};
const row={id:'123',at:'2026-12-20T23:17:31Z',stage:'full_time',provider:'youtube',video_id:'notPrivate1',evidence:{rival:'TEN',leg:'vuelta',score:[2,0],
team:{xg:{team:3.94,opponent:.68}},players:[{player:'Manu',basic:{goles:1,posesion_perdida:0,kilometros:9},advanced:{pases_clave:0,xa:0,pases_completados_bajo_presion:5,pases_bajo_presion:6,duelos_defensivos_ganados:4,duelos_defensivos:4}}]}};
test('requests may identify scope but not supply evidence or override club',()=>{
 assert.equal(parseAnalystRequest({...input,clubId:'other'}),null);
 assert.equal(parseAnalystRequest({...input,scope:{...input.scope,matchIds:['strange']}}),null);
 assert.equal(parseAnalystRequest({...input,question:'x'.repeat(401)}),null);
 assert.equal(parseAnalystRequest({...input,evidence:[{value:'invented'}]}).evidence,undefined);
});
test('all allowlisted advanced fields from scoped full-time verified rows; zeros retained; unobserved metrics absent',()=>{
 const scope=parseAnalystRequest(input).scope;
 const e=analystEvidence(scope,[row,{...row,stage:'half_time',evidence:{...row.evidence,score:[99,99]}},{...row,id:'999'}],{},[]).evidence;
 const facts=e.map(x=>x.value).join(' ');
 assert.match(facts,/pases clave: 0/);
 assert.match(facts,/xA: 0/);
 assert.match(facts,/duelos defensivos ganados: 4/);
 assert.match(facts,/pases completados bajo presión: 5/);
 assert.match(facts,/posesiones perdidas: 0/);
 assert.doesNotMatch(facts,/99–99|intercepciones:|bloqueos:/);
 assert.ok(e.every(x=>x.source.url==='https://www.youtube.com/watch?v=notPrivate1'));
 const duplicate=analystEvidence(scope,[row,row],{},[]);
 assert.deepEqual(duplicate.ambiguous,['123']);assert.equal(duplicate.evidence.length,0);
});
test('historical archive and published story are separately labeled; unscoped article cannot leak into named fixture',()=>{
 const scope=parseAnalystRequest(input).scope, story={startsAt:'2026-12-20',body:'Publicada de prueba'};
 assert.equal(analystEvidence({...scope,story:true},[row],{},[story]).evidence.some(x=>x.kind==='published_chronicle'),false);
 const e=analystEvidence({...scope,matchIds:[],historical:true,story:true},[],{players:[{name:'Manu',goals:4,passes_completed:12}]},[story]).evidence;
 assert.match(e[0].value,/Histórico de amistosos EA/);assert.equal(e[1].kind,'published_chronicle');
});
test('unsupported deterministic metric still resolves precise scope for conversational request',()=>{
 const d={timezone:'Europe/Madrid',matches:[{id:'123',name:'Winter Cup · Vuelta · TEN',at:'2026-12-20T23:17:31Z',final:{players:[{name:'Manu',stats:{}}]}}]};
 const q='¿Cuántos bloqueos hizo Manu en la vuelta contra TEN?';
 assert.match(answerMatchChat(d,q).text,/Todavía no puedo/);
 assert.deepEqual(answerMatchChat(d,q,{scopeOnly:true}).focus.matchIds,['123']);
});
test('provider call uses only read evidence and validates placeholders; no model free digits or unknown references',async()=>{
 const q=parseAnalystRequest(input), {evidence}=analystEvidence(q.scope,[row],{},[]);
 const body=analystProviderRequest(q,evidence);
 assert.equal(JSON.parse(body).store,false);
 assert.equal(JSON.parse(body).options.rejectIfBusy,true);
 const mock=await callAnalystProvider(body,{accountId:'0'.repeat(32),token:'fixture'},async(url,options)=>{
   assert.match(url,/api\.cloudflare\.com/);assert.equal(options.redirect,'error');
   return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({paragraphs:[{text:'La ficha acredita {{E1}}',refs:['E1']}]})}}]});
 });
 const result=renderAnalystReply(mock,evidence);assert.match(result.text,/marcador 2–0/);assert.equal(result.sources.length,1);
 for(const p of [{text:'Inventado 12 {{E1}}',refs:['E1']},{text:'{{E99}}',refs:['E99']}])
   assert.throws(()=>renderAnalystReply({paragraphs:[p]},evidence));
});
test('provider failures have bounded, privacy-safe diagnostics',async()=>{
 const {analystFailureKind}=await import('../supabase/functions/_shared/analyst-ai.ts');
 const config={accountId:'0'.repeat(32),token:'fixture'};
 for(const [status,body,kind] of [[429,{},'provider_quota'],[400,{errors:[{code:3040,message:'private'}]},'provider_busy'],[403,{},'provider_auth'],[404,{},'provider_model'],[200,{choices:[{finish_reason:'stop',message:{content:'not JSON'}}]},'invalid_response']]){
  await assert.rejects(callAnalystProvider('{}',config,async()=>Response.json(body,{status})),e=>analystFailureKind(e)===kind);
 }
 assert.equal(analystFailureKind(Error('private payload')),'unknown');
 await assert.rejects(callAnalystProvider('{}',config,async()=>{throw new DOMException('secret','TimeoutError')}),e=>analystFailureKind(e)==='provider_timeout');
});
test('qualitative prose may use separately cited server-rendered facts without duplicating figures',()=>{
 const q=parseAnalystRequest(input), {evidence}=analystEvidence(q.scope,[row],{},[]);
 const ans=renderAnalystReply({paragraphs:[{text:'El equipo se impuso; el marcador confirma la lectura.',refs:['E1']}]},evidence);
 assert.match(ans.text,/marcador 2–0/);
 assert.equal(ans.sources.length,1);
 for(const text of ['Ganó 2–0','El día 20','{{E0}}','{{E99}']) assert.throws(()=>renderAnalystReply({paragraphs:[{text,refs:['E1']}]},evidence));
});
test('a separately verified qualitative alternate can replace a rejected numeric interpretation',()=>{
 const q=parseAnalystRequest(input), {evidence}=analystEvidence(q.scope,[row],{},[]);
 const ans=renderAnalystReply({paragraphs:[{text:'Ganó 9–0',alternateText:'El marcador confirma el triunfo.',refs:['E1']}]},evidence);
 assert.match(ans.text,/El marcador confirma el triunfo/);
 assert.match(ans.text,/marcador 2–0/);
 assert.doesNotMatch(ans.text,/9–0/);
 assert.throws(()=>renderAnalystReply({paragraphs:[{text:'9–0',alternateText:'8–0',refs:['E1']}]},evidence),/unsupported_number/);
});
test('a Twitch scoreboard does not replace basic EA player statistics or team OCR',()=>{
 const scope=parseAnalystRequest(input).scope;
 const scoreOnly={...row,provider:'twitch',video_id:'2967106959',evidence:{score:[2,0],rival:'TEN',team:{},players:[],
  videoTimeline:{kind:'final_scoreboard',sourceSecond:20,minutesFor:[54,87],minutesAgainst:[]}}};
 const archived={id:'123',at:row.at,type:'friendlyMatch',rival:'TEN',score:[2,0],
   players:[{name:'Manu',stats:{goles:1,asistencias:2}}],teamVideo:[{stage:'full_time',metrics:{xg:{team:3.94,opponent:.68}}}]};
 const facts=analystEvidence(scope,[scoreOnly],{},[],[archived]).evidence;
 assert.match(facts.map(f=>f.value).join(' '),/54, 87/);
 assert.match(facts.map(f=>f.value).join(' '),/Manu.*asistencias: 2/);
 assert.match(facts.map(f=>f.value).join(' '),/xG: equipo 3,94/);
});

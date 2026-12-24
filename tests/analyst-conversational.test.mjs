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
 for(const p of [{text:'Inventado 12 {{E1}}',refs:['E1']},{text:'{{E99}}',refs:['E99']},{text:'Sin dato',refs:['E1']}])
   assert.throws(()=>renderAnalystReply({paragraphs:[p]},evidence));
});

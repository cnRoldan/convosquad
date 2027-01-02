import test from 'node:test';
import assert from 'node:assert/strict';
import {requestChronicleDraft} from '../supabase/functions/_shared/chronicle-ai.ts';
import {reviewedChronicleParagraphs,reviewedChronicleXgFacts} from '../supabase/functions/_shared/chronicle-reviewed-video.ts';
import {workersAiChronicle} from '../supabase/functions/_shared/chronicle-workers-ai.ts';
import {analystEvidence,renderAnalystReply} from '../supabase/functions/_shared/analyst-ai.ts';

const rowId='40000000-0000-0000-0000-000000000001';
const row=(stage,xg,extras={})=>({id:'123',match_row_id:rowId,at:'2026-12-20T23:17:31Z',stage,catalog_version:1,provider:'youtube',video_id:'notPrivate1',evidence:{
 rival:'Rival ficticio', leg:'vuelta', score:stage==='full_time'?[2,0]:[0,0],team:{xg:{team:xg[0],opponent:xg[1]},shots:{team:10,opponent:2}},players:[]},...extras});
const final=row('full_time',[3.94,.68]), half=row('half_time',[1.19,0]);
const session={callId:'1',startsAt:'2026-12-20T20:50:00Z',endsAt:'2026-12-20T23:00:00Z',status:'closed',premium:true,revision:'a',previous:[],current:[
 {callId:'1',matchId:rowId,playerKey:'player-private',archiveContext:'archive-private',position:'defender',scope:'friendlyMatch',displayName:'Nombre privado',playedAt:'2026-12-20T23:17:31Z',seconds:1200,goals:0,assists:0,passesMade:15,passesAttempted:20}
]};
const now=Date.parse('2026-12-21T02:00:00Z');
const resultFor=(id='V1',text='La creación tuvo peso en el partido. {{V1}}',scope='friendlyMatch')=>({headline:'La creación tuvo peso',observations:[{scope,text,evidenceIds:['E1'],videoEvidenceId:id}]});
test('typed xG fact enters model input as anonymous scope; verified source substitution is in article body',async()=>{
 let request;
 const writer=workersAiChronicle({mode:'workers-free',accountId:'0'.repeat(32),token:'fixture'},async(_,options)=>{
  request=JSON.parse(options.body);return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(resultFor())}}]});
 });
 const result=await requestChronicleDraft(session,now,writer,{useVerifiedScoringFallback:true,reviewedVideo:[half,final]});
 const input=JSON.parse(request.messages[1].content);
 assert.deepEqual(input.reviewedVideoFacts[0],{id:'V1',match:'M1',phase:'full_time',metric:'xg',team:3.94,opponent:.68});
 assert.ok(input.reviewedVideoFacts.some(f=>f.metric==='collective'&&f.metrics.shots[0]===10));
 assert.doesNotMatch(JSON.stringify(request),/Rival ficticio|Nombre privado|player-private|archive-private|notPrivate1|40000000-0000/);
 assert.equal(result.state,'draft');assert.match(result.draft.observations[0].text,/Rival ficticio \(vuelta\), al final: 3,94–0,68 xG/);
 assert.deepEqual(result.usedReviewedXg,['123:full_time']);
 const appendix=reviewedChronicleParagraphs([half,final],result.usedReviewedXg).join(' ');
 assert.doesNotMatch(appendix,/3,94–0,68 xG/);assert.match(appendix,/Al descanso: 1,19–0,00 xG/);
 const facts=analystEvidence({matchIds:['123'],phase:'final',names:[],historical:false,story:false},[half,final],{},[]).evidence;
 const fact=facts.find(e=>e.value.includes('xG: equipo 3,94 / rival 0,68'));
 assert.ok(fact);assert.match(renderAnalystReply({paragraphs:[{text:'Lectura de las ocasiones: {{'+fact.id+'}}',refs:[fact.id]}]},facts).text,/3,94.*0,68/);
});
test('phase, exact archive row identity, missing and conflicting data remain guarded',async()=>{
 assert.deepEqual(reviewedChronicleXgFacts([final],[final.id]),[]);
 assert.deepEqual(reviewedChronicleXgFacts([{...final,match_row_id:'40000000-0000-0000-0000-000000000002'}],[rowId]),[]);
 assert.deepEqual(reviewedChronicleXgFacts([final,row('full_time',[5,1])],[rowId]),[]);
 const h=reviewedChronicleXgFacts([half],[rowId])[0];assert.equal(h.input.phase,'half_time');assert.match(h.text,/al descanso/);
 for(const invalid of [resultFor('V999','{{V999}}'),resultFor('V1','Inventó 10 xG. {{V1}}'),resultFor('V1','P1 lideró este partido. {{V1}}'),resultFor('V1','Sin marcador'),resultFor('V1','{{V1}} y {{V2}}')])
  await assert.rejects(requestChronicleDraft(session,now,async()=>invalid,{useVerifiedScoringFallback:true,reviewedVideo:[final]}),e=>e.kind==='evidence');
 const old=await requestChronicleDraft(session,now,async()=>({headline:'Pase y control',observations:[{scope:'friendlyMatch',text:'P1 contribuyó en el pase.',evidenceIds:['E1']}]}),{useVerifiedScoringFallback:true,reviewedVideo:[final]});
 // A valid model draft that omits verified video evidence now receives a grounded lead observation.
 assert.deepEqual(old.usedReviewedXg,['123:full_time']);
 assert.match(old.draft.observations[0].text,/Rival ficticio \(vuelta\), al final: 3,94–0,68 xG/);
 assert.ok(old.draft.observations.some(observation=>observation.text.includes('contribuyó en el pase.')));
 assert.doesNotMatch(reviewedChronicleParagraphs([final],old.usedReviewedFacts).join(' '),/3,94–0,68 xG/);
});
test('Twitch score timeline is scoped to the same archived fixture and rendered without inventing scorer or statistics',async()=>{
 const rawFinal={...final,provider:'twitch',video_id:'2967106959',evidence:{rival:'Rival ficticio',score:[2,0],team:{},players:[],
   videoTimeline:{kind:'final_scoreboard',sourceSecond:1901,minutesFor:[54,87],minutesAgainst:[]}}};
 const rawHalf={...half,provider:'twitch',video_id:'2967106959',evidence:{rival:'Rival ficticio',score:[0,0],team:{},players:[]}};
 let request;
 const result=await requestChronicleDraft(session,now,async input=>{request=input;return resultFor('V1','El resultado llegó tras el descanso. {{V1}}');},
   {useVerifiedScoringFallback:true,reviewedVideo:[rawHalf,rawFinal]});
 assert.deepEqual(request.reviewedVideoFacts,[{id:'V1',match:'M1',phase:'full_time',metric:'score_timeline',final:[2,0],half:[0,0],minutesFor:[54,87],minutesAgainst:[]}]);
 assert.match(result.draft.observations[0].text,/descanso 0–0; final 2–0; tantos de Wabi en 54′, 87′/);
 assert.equal(reviewedChronicleParagraphs([rawHalf,rawFinal],result.usedReviewedFacts).length,0);
 assert.match(reviewedChronicleParagraphs([rawHalf,rawFinal]).join(' '),/54′, 87′/);
 const incomplete={...rawFinal,evidence:{...rawFinal.evidence,videoTimeline:{kind:'final_scoreboard',sourceSecond:1901,minutesFor:[54],minutesAgainst:[]}}};
 await requestChronicleDraft(session,now,async input=>{assert.equal(input.reviewedVideoFacts[0].minutesFor,undefined);return resultFor('V1','{{V1}}');},
 {useVerifiedScoringFallback:true,reviewedVideo:[rawHalf,incomplete]});
});
test('OCR-only half without score informs the model as a partial measurement, never final',async()=>{
 const ocr={...half,evidence:{source_kind:'team_ocr',score:null,rival:'Fixture',players:[],team:{possession_pct:{team:60,opponent:40},key_passes:{team:2,opponent:1}}}};
 await requestChronicleDraft(session,now,async input=>{
   assert.deepEqual(input.reviewedVideoFacts,[{id:'V1',match:'M1',phase:'half_time',metric:'collective',metrics:{possession_pct:[60,40],key_passes:[2,1]}}]);
   return resultFor('V1','El control con balón fue mayor al descanso. {{V1}}');},
 {useVerifiedScoringFallback:true,reviewedVideo:[ocr]});
});
test('worker can recover invalid video reference without retries or fabricated measures',async()=>{
 const result=await requestChronicleDraft(session,now,async()=>resultFor('V999','{{V999}}'),
   {useVerifiedScoringFallback:true,useVerifiedVideoFallback:true,reviewedVideo:[final]});
 assert.equal(result.state,'draft');assert.equal(result.usedVerifiedFallback,true);
 assert.match(reviewedChronicleParagraphs([final]).join(' '),/3,94–0,68 xG/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import * as legacy from '../supabase/functions/_shared/chronicle-legacy-ai.ts';
import * as pilot from '../supabase/functions/_shared/chronicle-ai.ts';
const sample=(scope,playerKey,position)=>({playerKey,scope,archiveContext:'a',position,matchId:scope,callId:'c',displayName:playerKey,playedAt:'2026-12-28T22:00:00Z',seconds:5400,goals:0,assists:0,passesMade:15,passesAttempted:20,tacklesMade:4,tacklesAttempted:6});
const session={callId:'c',startsAt:'2026-12-28T20:50:00Z',endsAt:'2026-12-28T23:00:00Z',revision:'r',status:'closed',premium:true,current:[sample('friendlyMatch','Defensor','defender'),sample('leagueMatch','Medio','midfielder')],previous:[]};
const now=Date.parse('2026-12-29T10:00:00Z');
const options={useVerifiedScoringFallback:true,useVerifiedModeRecovery:true};
const writer=(input,text,scope='friendlyMatch',id='E1')=>({headline:'Salida con balón',observations:[{scope,text,evidenceIds:[id]}]});
for(const [name,mod] of [['legacy',legacy],['pilot',pilot]]) {
 test(name+' rewrite validates and keeps canonical scope',async()=>{
   let attempts=0;const r=await mod.requestChronicleDraft(session,now,async input=>{attempts++; if(attempts===2)assert.match(input.editorBrief,/Corrección obligatoria/);return writer(input,attempts===1?'En Liga EA P1 tuvo precisión.':'P1 sostuvo la salida de balón.');},options);
   assert.equal(attempts,2);assert.equal(r.state,'draft');assert.equal(r.modeRecovered,true);assert.match(r.draft.observations[0].text,/^Amistosos: Defensor sostuvo/);
 });
 test(name+' repeat mismatch uses independently rebuilt fallback',async()=>{
   let attempts=0;const r=await mod.requestChronicleDraft(session,now,async input=>{attempts++;return writer(input,'En Liga EA P1 tuvo precisión.');},options);
   assert.equal(attempts,2);assert.equal(r.state,'draft');assert.equal(r.usedVerifiedFallback,true);assert.equal(r.modeRecovered,true);assert.match(r.draft.headline,/Datos verificados/);assert.ok(!r.draft.observations.some(o=>o.text.includes('tuvo precisión')));
 });
 test(name+' other clubs keep original validator',async()=>{
   let attempts=0;await assert.rejects(mod.requestChronicleDraft(session,now,async input=>{attempts++;return writer(input,'En Liga EA P1 tuvo precisión.');},{useVerifiedScoringFallback:true}),e=>e.prose?.rule==='mode');assert.equal(attempts,1);
 });
 test(name+' cannot bypass evidence check with mode recovery',async()=>{
   let attempts=0;await assert.rejects(mod.requestChronicleDraft(session,now,async input=>{attempts++;return attempts===1?writer(input,'En Liga EA P1 tuvo precisión.'):writer(input,'P1 sostuvo el juego.','friendlyMatch','E2');},options), e=>e.kind==='evidence');assert.equal(attempts,2);
 });
 test(name+' canonical redundant prefix untouched',async()=>{
   let attempts=0;const r=await mod.requestChronicleDraft(session,now,async input=>{attempts++;return writer(input,'Amistosos: P1 sostuvo la salida.');},options);assert.equal(attempts,1);assert.equal(r.state,'draft');assert.match(r.draft.observations[0].text,/^Amistosos: Defensor sostuvo/);
 });
}

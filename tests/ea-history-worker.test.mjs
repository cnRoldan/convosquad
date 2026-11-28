import assert from 'node:assert/strict';
import { test } from 'node:test';
import { collectEaHistory } from '../supabase/functions/_shared/ea-history-worker.ts';
const job={period_id:'fixture',club_id:'fixture',ea_club_id:'16306',platform:'common-gen5',began_at:new Date().toISOString(),lease_id:'fixture'};
test('collector requests every match type and all five available snapshot sources without dropping raw fields',async()=>{
 const paths=[];
 const data=await collectEaHistory(job,async(url,options)=>{const u=new URL(url);paths.push(u.pathname);assert.ok(options.headers['User-Agent'].includes('Chrome/'));return Response.json(u.pathname.endsWith('/matches')?[{matchId:99,timestamp:Math.floor(Date.now()/1000),clubs:{16306:{}},custom:{newField:'kept'}}]:u.pathname.endsWith('/info')?{16306:{name:'Wabi Sabi'}}:{available:'kept'});});
 assert.deepEqual(data.matches.map(m=>m.kind).sort(),['friendlyMatch','leagueMatch','playoffMatch']);
 assert.equal(data.matches[0].data.custom.newField,'kept');assert.equal(Object.keys(data.snapshots).length,5);assert.equal(paths.length,8);assert.deepEqual(data.errors,[]);
});
test('partial failures retain successful sources and respect EA Retry-After',async()=>{
 const data=await collectEaHistory(job,async url=>url.includes('friendlyMatch')?new Response('limited',{status:429,headers:{'Retry-After':'1200'}}):Response.json(url.includes('/matches?')?[]:url.includes('/clubs/info?')?{16306:{name:'Wabi Sabi'}}:{}));
 assert.deepEqual(data.errors,['friendlyMatch']);assert.equal(data.retrySeconds,1200);assert.equal(Object.keys(data.snapshots).length,5);
 let called=false;await assert.rejects(collectEaHistory({...job,ea_club_id:'../admin'},async()=>{called=true;}),/Unsupported/);assert.equal(called,false);
});

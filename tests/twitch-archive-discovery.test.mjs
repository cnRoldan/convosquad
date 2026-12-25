import test from 'node:test';
import assert from 'node:assert/strict';
import { discoverTwitchArchives } from '../supabase/functions/_shared/twitch-archive-discovery.ts';

const config={clientId:'client',clientSecret:'server-only'};
const job={token:'00000000-0000-4000-8000-000000000001',channelId:'12345',start:'2026-12-20T21:00:00Z',end:'2026-12-21T02:00:00Z',attempts:1};
const vod=(id='111',stream_id='222',extra={})=>({id,stream_id,user_id:'12345',type:'archive',viewable:'public',title:'entra y saluda 😁',created_at:'2026-12-20T20:45:00Z',duration:'3h4m5s',...extra});
const appToken={access_token:'app-test-token',expires_in:3600,token_type:'bearer'};
function transport(responses,calls) {
 return async (url,options)=>{
  const u=new URL(url); calls.push([u,options]);
  assert.equal(options.redirect,'error');
  return Response.json(responses.shift());
 };
}
test('server uses official app token and Helix archive window, never rejects generic titles',async()=>{
 const calls=[];
 const result=await discoverTwitchArchives(config,job,transport([appToken,{data:[{id:'333',user_id:'12345',started_at:'2026-12-22T00:00:00Z'}]},
  {data:[vod(),vod('2','333'),vod('3','4',{user_id:'999'}),vod('5','6',{viewable:'private'}),vod('7','8',{created_at:job.end})],pagination:{cursor:'next'}},
  {data:[vod(),vod('444','555',{title:'FIFA CLUBES PRO'})],pagination:{}}],calls));
 assert.equal(result.outcome,'found');
 assert.deepEqual(result.candidates.map(item=>[item.id,item.football_title_hint]),[['111',false],['444',true]]);
 assert.equal(calls[0][0].href,'https://id.twitch.tv/oauth2/token');
 assert.equal(calls[0][1].body.get('grant_type'),'client_credentials');
 assert.equal(calls[0][1].body.get('client_secret'),config.clientSecret);
 assert.equal(calls[1][0].pathname,'/helix/streams');
 assert.equal(calls[2][0].pathname,'/helix/videos');
 assert.equal(calls[2][0].searchParams.get('type'),'archive');
 assert.equal(calls[3][0].searchParams.get('after'),'next');
 assert.equal(calls[2][1].headers.Authorization,'Bearer app-test-token');
 assert.equal(calls[0][1].signal,calls[3][1].signal);
 assert.ok(!JSON.stringify(result).includes('app-test-token'));
});
test('partial pagination and a currently live overlapping stream do not mean no video',async()=>{
 const capped=await discoverTwitchArchives(config,job,transport([appToken,{data:[]},
  {data:[],pagination:{cursor:'a'}},{data:[],pagination:{cursor:'b'}},{data:[],pagination:{cursor:'c'}}],[]));
 assert.equal(capped.outcome,'partial');
 const running=await discoverTwitchArchives(config,job,transport([appToken,
  {data:[{id:'222',user_id:'12345',started_at:job.start}]},{data:[vod()],pagination:{}}],[]));
 assert.equal(running.outcome,'partial');assert.equal(running.candidates.length,0);
});
test('invalid jobs never contact provider and bad token fails closed',async()=>{
 await assert.rejects(discoverTwitchArchives(config,{...job,end:job.start},()=>assert.fail('provider called')));
 await assert.rejects(discoverTwitchArchives(config,job,transport([{access_token:'bad'}],[])));
});

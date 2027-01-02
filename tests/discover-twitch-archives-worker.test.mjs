import test from 'node:test';
import assert from 'node:assert/strict';

test('discovery worker is opted-in, secret-gated, uses configured club only and records metadata without touching media',async()=>{
 const club='00000000-0000-4000-8000-000000000001';
 const job={token:'00000000-0000-4000-8000-000000000002',channelId:'12345',start:'2026-12-20T21:00:00Z',end:'2026-12-21T02:00:00Z',attempts:1};
 const env={SUPABASE_URL:'https://test.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'server-key',TWITCH_PILOT_CLUB_ID:club,
  TWITCH_CLIENT_ID:'test-client',TWITCH_CLIENT_SECRET:'never-expose-secret',TWITCH_DISCOVERY_WORKER_SECRET:'secret-test-worker-'.repeat(3)};
 let handler,claimed=null,providerError=false,finished=null;
 const calls=[];
 const oldFetch=globalThis.fetch;
 globalThis.Deno={env:{get:k=>env[k]},serve:fn=>{handler=fn;}};
 globalThis.fetch=async (input,init)=>{
  const request=new Request(input,init),url=new URL(request.url);calls.push(url.origin+url.pathname);
  if(url.pathname==='/rest/v1/rpc/claim_twitch_archive_discovery') {
   assert.deepEqual(await request.json(),{p_club:club});
   return Response.json(claimed);
  }
  if(url.pathname==='/oauth2/token' && url.origin==='https://id.twitch.tv') {
   if(providerError) return Response.json({}, {status:429});
   return Response.json({access_token:'app-token',token_type:'bearer',expires_in:3600});
  }
  if(url.pathname==='/helix/streams' && url.origin==='https://api.twitch.tv') return Response.json({data:[]});
  if(url.pathname==='/helix/videos' && url.origin==='https://api.twitch.tv') return Response.json({data:[{
   id:'111',stream_id:'222',user_id:job.channelId,title:'entra y saluda 😁',created_at:job.start,duration:'37m2s',type:'archive',viewable:'public',
  }],pagination:{}});
  if(url.pathname==='/rest/v1/rpc/finish_twitch_archive_discovery') {
   finished=await request.json(); return Response.json(true);
  }
  assert.fail('Unexpected outbound request: '+url);
 };
 try {
  await import('../supabase/functions/discover-twitch-archives/index.ts');
  const start=(bearer=env.TWITCH_DISCOVERY_WORKER_SECRET)=>handler(new Request(env.SUPABASE_URL+'/functions/v1/discover-twitch-archives',{
   method:'POST',headers:{authorization:'Bearer '+bearer,'content-type':'application/json'},body:JSON.stringify({clubId:'wrong',channelId:'other'}),
  }));
  assert.equal((await start('user-session')).status,401);assert.equal(calls.length,0);
  assert.equal((await start()).status,503);assert.equal(calls.length,0);
  env.TWITCH_DISCOVERY_MODE='metadata-pilot';
  assert.deepEqual(await (await start()).json(),{state:'idle'});
  assert.equal(calls.length,1); // No token exchange when idle.
  claimed=job;
  assert.deepEqual(await (await start()).json(),{state:'found'});
  assert.deepEqual(finished,{p_token:job.token,p_outcome:'found',p_candidates:[{id:'111',stream_id:'222',title:'entra y saluda 😁',
   created_at:'2026-12-20T21:00:00.000Z',estimated_end_at:'2026-12-20T21:37:02.000Z',football_title_hint:false}]});
  providerError=true;
  assert.deepEqual(await (await start()).json(),{state:'error'});
  assert.deepEqual(finished,{p_token:job.token,p_outcome:'error',p_candidates:[]});
 }finally{globalThis.fetch=oldFetch;delete globalThis.Deno;}
});

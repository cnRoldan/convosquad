import test from 'node:test';
import assert from 'node:assert/strict';

test('Twitch edge callback gates pilot and actor; claims once, validates provider identity, never exposes tokens', async ()=>{
  const club='00000000-0000-4000-8000-000000000001';
  const actor='00000000-0000-4000-8000-000000000002';
  const state='00000000-0000-4000-8000-000000000003';
  const wrong='00000000-0000-4000-8000-000000000004';
  const env={SUPABASE_URL:'https://test.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'server-key',
    TWITCH_PILOT_CLUB_ID:club,TWITCH_CLIENT_ID:'test-client',TWITCH_CLIENT_SECRET:'never-expose-secret'};
  let handler,claimed=false,validIdentity=true,saveCount=0;
  const calls=[];
  const oldFetch=globalThis.fetch;
  globalThis.Deno={env:{get:k=>env[k]},serve:fn=>{handler=fn;}};
  globalThis.fetch=async (input,init)=>{
    const request=new Request(input,init);
    const url=new URL(request.url);
    calls.push(url.origin+url.pathname);
    if(url.pathname==='/auth/v1/user') {
      assert.equal(request.headers.get('authorization'),'Bearer user-session');
      return Response.json({id:actor});
    }
    if(url.pathname==='/rest/v1/rpc/begin_twitch_identity_link') {
      assert.deepEqual(await request.json(),{p_club:club,p_user:actor});
      return Response.json(state);
    }
    if(url.pathname==='/rest/v1/rpc/claim_twitch_identity_link') {
      assert.deepEqual(await request.json(),{p_state:state});
      if(claimed) return Response.json(null);
      claimed=true;
      return Response.json({club_id:club});
    }
    if(url.pathname==='/oauth2/token' && url.origin==='https://id.twitch.tv') {
      const body=new URLSearchParams(await request.text());
      assert.equal(body.get('client_secret'),env.TWITCH_CLIENT_SECRET);
      assert.equal(body.get('code'),'oauth-code');
      assert.equal(body.get('redirect_uri'),env.SUPABASE_URL+'/functions/v1/twitch-link-callback');
      return Response.json({access_token:'provider-token',refresh_token:'provider-refresh'});
    }
    if(url.pathname==='/oauth2/validate' && url.origin==='https://id.twitch.tv') {
      assert.equal(request.headers.get('authorization'),'OAuth provider-token');
      return Response.json({client_id:validIdentity?env.TWITCH_CLIENT_ID:'other-client',login:'captain',user_id:'12345'});
    }
    if(url.pathname==='/rest/v1/rpc/finish_twitch_identity_link') {
      assert.deepEqual(await request.json(),{p_state:state,p_twitch_id:'12345',p_login:'captain'});
      saveCount++;
      return Response.json(true);
    }
    assert.fail('Unexpected outbound request: '+url);
  };
  try {
    await import('../supabase/functions/twitch-link-callback/index.ts');
    assert.equal(typeof handler,'function');
    const endpoint=env.SUPABASE_URL+'/functions/v1/twitch-link-callback';
    const post=(body,jwt='user-session')=>handler(new Request(endpoint,{method:'POST',headers:{'content-type':'application/json',...(jwt?{authorization:'Bearer '+jwt}:{})},body:JSON.stringify(body)}));
    assert.equal((await post({clubId:club,action:'start'},'')).status,401);
    assert.deepEqual(calls,[]);
    assert.equal((await post({clubId:wrong,action:'start'})).status,403);
    assert.ok(!calls.some(path=>path.includes('/rpc/')));
    const flow=await post({clubId:club,action:'start',userId:wrong});
    assert.equal(flow.status,200);
    const response=await flow.json();
    const authorize=new URL(response.url);
    assert.equal(authorize.origin,'https://id.twitch.tv');
    assert.equal(authorize.searchParams.get('state'),state);
    assert.equal(authorize.searchParams.get('redirect_uri'),endpoint);
    assert.ok(!JSON.stringify(response).includes(env.TWITCH_CLIENT_SECRET));
    assert.equal((await handler(new Request(endpoint+'?state=bad&code=x'))).status,400);
    const callback=()=>handler(new Request(endpoint+'?state='+state+'&code=oauth-code'));
    validIdentity=false;
    assert.equal((await callback()).status,400);
    assert.equal(saveCount,0);
    // A replay of claimed state never exchanges again even with valid identity.
    validIdentity=true;
    const tokenExchanges=calls.filter(path=>path.endsWith('/oauth2/token')).length;
    assert.equal((await callback()).status,400);
    assert.equal(calls.filter(path=>path.endsWith('/oauth2/token')).length,tokenExchanges);
    claimed=false;
    const success=await callback();
    assert.equal(success.status,200);
    const page=await success.text();
    assert.ok(page.includes('Cuenta de Twitch vinculada'));
    assert.ok(!page.includes('provider-token')&&!page.includes('provider-refresh')&&!page.includes(env.TWITCH_CLIENT_SECRET));
    assert.equal(saveCount,1);
  } finally {globalThis.fetch=oldFetch;delete globalThis.Deno;}
});

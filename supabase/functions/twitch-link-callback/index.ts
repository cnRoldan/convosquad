import { createClient } from '@supabase/supabase-js';

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, apikey, x-client-info, content-type, traceparent, tracestate, baggage',
  'access-control-allow-methods': 'POST, OPTIONS',
  'cache-control': 'no-store',
};
const settings = () => ({
  url: Deno.env.get('SUPABASE_URL'),
  key: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
  club: Deno.env.get('TWITCH_PILOT_CLUB_ID'),
  client: Deno.env.get('TWITCH_CLIENT_ID'),
  secret: Deno.env.get('TWITCH_CLIENT_SECRET'),
});
const reply = (data: unknown, status=200) => Response.json(data, {status, headers: cors});
const callbackResponse = (ok: boolean) => new Response(
  '<!doctype html><html lang="es"><meta charset="utf-8"><title>ConvoSquad · Twitch</title>' +
  (ok ? '<h1>Cuenta de Twitch vinculada</h1><p>Vuelve a ConvoSquad y actualiza la lista de canales. La vinculación identifica el canal; todavía no autoriza la descarga de vídeo.</p>'
    : '<h1>No se pudo vincular Twitch</h1><p>Vuelve a ConvoSquad para volver a iniciar la vinculación.</p>') + '</html>',
  {status:ok?200:400,headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer',
    'content-security-policy':"default-src 'none'; frame-ancestors 'none'"}}
);

Deno.serve(async request => {
  if (request.method==='OPTIONS') return new Response(null,{status:204,headers:cors});
  if (!['POST','GET'].includes(request.method)) return reply({state:'method_not_allowed'},405);
  const c=settings();
  if (!c.url || !c.key || !c.club || !UUID.test(c.club) || !c.client || !c.secret)
    return request.method==='GET'?callbackResponse(false):reply({state:'pilot_unavailable'},503);
  const callback=c.url.replace(/\/$/,'')+'/functions/v1/twitch-link-callback';
  const db=createClient(c.url,c.key,{auth:{persistSession:false,autoRefreshToken:false}});
  try {
    if(request.method==='GET') {
      const query=new URL(request.url).searchParams;
      const state=query.get('state'), code=query.get('code');
      if(!state || !UUID.test(state) || !code || code.length>2048 || query.has('error')) return callbackResponse(false);
      const claim=await db.rpc('claim_twitch_identity_link',{p_state:state});
      if(claim.error || claim.data?.club_id!==c.club) return callbackResponse(false);
      const exchange=await fetch('https://id.twitch.tv/oauth2/token',{
        method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},redirect:'error',
        signal:AbortSignal.timeout(10_000),
        body:new URLSearchParams({client_id:c.client,client_secret:c.secret,code,redirect_uri:callback,grant_type:'authorization_code'}),
      });
      if(!exchange.ok) return callbackResponse(false);
      const token=(await exchange.json()).access_token;
      if(typeof token!=='string' || !token) return callbackResponse(false);
      const validation=await fetch('https://id.twitch.tv/oauth2/validate',{
        headers:{authorization:'OAuth '+token},redirect:'error',signal:AbortSignal.timeout(10_000),
      });
      if(!validation.ok) return callbackResponse(false);
      const identity=await validation.json();
      if(identity.client_id!==c.client || typeof identity.user_id!=='string' || !/^[0-9]{1,30}$/.test(identity.user_id)
        || typeof identity.login!=='string' || !/^[a-z0-9_]{1,25}$/.test(identity.login)) return callbackResponse(false);
      // The OAuth session is not maintained; only server-verified public identity persists.
      const saved=await db.rpc('finish_twitch_identity_link',{p_state:state,p_twitch_id:identity.user_id,p_login:identity.login});
      return callbackResponse(!saved.error && saved.data===true);
    }
    const jwt=request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
    if(!jwt) return reply({state:'unauthorized'},401);
    const auth=await db.auth.getUser(jwt);
    const actor=auth.data.user?.id;
    if(auth.error || !actor) return reply({state:'unauthorized'},401);
    const body=await request.json();
    if(body.clubId!==c.club) return reply({state:'pilot_unavailable'},403);
    const args={p_club:c.club,p_user:actor};
    if(body.action==='list') {
      const links=await db.rpc('read_twitch_identity_links',args);
      return links.error?reply({state:'forbidden'},403):reply({links:links.data});
    }
    if(body.action==='unlink') {
      const deleted=await db.rpc('unlink_twitch_identity',args);
      return deleted.error?reply({state:'unlink_failed'},503):reply({state:'unlinked'});
    }
    if(body.action==='start') {
      const state=await db.rpc('begin_twitch_identity_link',args);
      if(state.error || typeof state.data!=='string' || !UUID.test(state.data)) return reply({state:'forbidden'},403);
      const url='https://id.twitch.tv/oauth2/authorize?'+new URLSearchParams({response_type:'code',
        client_id:c.client,redirect_uri:callback,scope:'openid',nonce:state.data,state:state.data,force_verify:'true'});
      return reply({url});
    }
    return reply({state:'invalid_action'},400);
  } catch {
    // No token, OAuth code, user or state logging.
    return request.method==='GET'?callbackResponse(false):reply({state:'failed'},503);
  }
});

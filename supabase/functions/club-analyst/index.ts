import {createClient} from '@supabase/supabase-js';
import {analystFailureKind,analystRequestAllowed,analystEvidence,analystProviderRequest,callAnalystProvider,parseAnalystRequest,pilotClub,renderAnalystReply} from '../_shared/analyst-ai.ts';
const headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store'};
const reply=(body:unknown,status=200)=>Response.json(body,{status,headers});
Deno.serve(async request=>{
  if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(request.method!=='POST')return reply({state:'invalid'},405);
  const authorization=request.headers.get('authorization');
  if(!authorization?.startsWith('Bearer '))return reply({state:'forbidden'},401);
  const raw=await request.text();
  if(raw.length>6000)return reply({state:'invalid'},400);
  let input;
  try {input=parseAnalystRequest(JSON.parse(raw));} catch {return reply({state:'invalid'},400);}
  if(!input)return reply({state:'invalid'},400);
  // Separate, opt-in mode; no paid or alternate model fallback.
  const mode=Deno.env.get('ANALYST_AI_MODE'),accountId=Deno.env.get('CHRONICLE_CF_ACCOUNT_ID'),token=Deno.env.get('CHRONICLE_CF_TOKEN');
  const url=Deno.env.get('SUPABASE_URL'),anon=Deno.env.get('SUPABASE_ANON_KEY'),key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if(mode!=='workers-free'||Deno.env.get('CHRONICLE_AI_MODE')!=='workers-free'||!accountId||!/^[a-f0-9]{32}$/i.test(accountId)||!token||!url||!anon||!key)
    return reply({state:'paused'});
  const client=createClient(url,anon,{global:{headers:{Authorization:authorization}},auth:{persistSession:false,autoRefreshToken:false}});
  const user=await client.auth.getUser(authorization.slice(7));
  if(user.error||!user.data.user)return reply({state:'forbidden'},403);
  const [video,archive,chronicles,scopedArchive]=await Promise.all([
    client.rpc('list_analyst_reviewed_video',{p_club_id:pilotClub}),
    client.rpc('read_ea_club_history',{p_club_id:pilotClub,p_offset:0,...(input.scope.historical?{p_match_type:'friendlyMatch'}:{})}),
    client.rpc('list_published_club_chronicles',{p_club_id:pilotClub}),
    client.rpc('read_analyst_scoped_archive',{p_club_id:pilotClub,p_match_ids:input.scope.matchIds}),
  ]);
  // Video RPC verifies captain/admin, latest chronicle RPC also requires premium.
  if(video.error||archive.error||chronicles.error||scopedArchive.error)return reply({state:'forbidden'},403);
  if(!analystRequestAllowed(input,video.data,archive.data,scopedArchive.data))return reply({state:'out_of_scope'});
  const evidence=analystEvidence(input.scope,video.data,archive.data,chronicles.data,scopedArchive.data);
  if(!evidence.evidence.length)return reply({state:'no_evidence'});
  if(evidence.ambiguous.length)return reply({state:'ambiguous'});
  // Video coverage is explicit; archive facts stay separately labelled.
  if(input.scope.matchIds.length>1&&evidence.missing.length===input.scope.matchIds.length&&input.scope.phase==='half')return reply({state:'partial'});
  let body;
  try {body=analystProviderRequest(input,evidence.evidence);} catch {return reply({state:'narrow'});}
  const service=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
  const reservation=await service.rpc('reserve_analyst_ai_request',{p_club_id:pilotClub,p_user_id:user.data.user.id});
  if(reservation.error||reservation.data!=='reserved')return reply({state:reservation.data==='quota'?'quota':'unavailable'});
  try {
    const value=await callAnalystProvider(body,{accountId,token});
    return reply({state:'answer',answer:renderAnalystReply(value,evidence.evidence)});
  } catch(error) {
    // Fixed diagnostic enum only; never log prompts, credentials, provider response or user identity.
    console.warn('analyst_ai_failure:'+analystFailureKind(error));
    // No retries or prompt logging. A failed provider request consumes its reservation.
    return reply({state:'unavailable'});
  }
});

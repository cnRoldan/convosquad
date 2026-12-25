import { createClient } from '@supabase/supabase-js';
import { authorizedWorker } from '../_shared/push-event.ts';
import { discoverTwitchArchives,parseTwitchDiscoveryJob } from '../_shared/twitch-archive-discovery.ts';

const validUuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
Deno.serve(async request=>{
 if(!authorizedWorker(request.headers.get('authorization'),Deno.env.get('TWITCH_DISCOVERY_WORKER_SECRET')))
  return Response.json({state:'unauthorized'},{status:401});
 if(request.method!=='POST') return Response.json({state:'method_not_allowed'},{status:405});
 const mode=Deno.env.get('TWITCH_DISCOVERY_MODE'),club=Deno.env.get('TWITCH_PILOT_CLUB_ID');
 const url=Deno.env.get('SUPABASE_URL'),key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
 const clientId=Deno.env.get('TWITCH_CLIENT_ID'),clientSecret=Deno.env.get('TWITCH_CLIENT_SECRET');
 if(mode!=='metadata-pilot' || !club || !validUuid.test(club) || !url || !key || !clientId || !clientSecret)
  return Response.json({state:'paused'},{status:503});
 // No caller-supplied club, channel, URL, or credentials.
 const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const claim=await db.rpc('claim_twitch_archive_discovery',{p_club:club});
 if(claim.error) return Response.json({state:'claim_failed'},{status:503});
 if(!claim.data) return Response.json({state:'idle'});
 let job;
 try {job=parseTwitchDiscoveryJob(claim.data);} catch{return Response.json({state:'invalid_claim'},{status:503});}
 let outcome:'found'|'partial'|'empty'|'error'='error';
 let candidates:unknown[]=[];
 try {
  const result=await discoverTwitchArchives({clientId,clientSecret},job);
  outcome=result.outcome;candidates=result.candidates;
 }catch{/* Retry via queue; no URL, player, token, or provider error logging. */}
 const done=await db.rpc('finish_twitch_archive_discovery',{p_token:job.token,p_outcome:outcome,p_candidates:candidates});
 if(done.error) return Response.json({state:'save_failed'},{status:503});
 return Response.json({state:done.data===true?outcome:'superseded'});
});

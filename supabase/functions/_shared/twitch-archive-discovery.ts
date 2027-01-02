// Official Helix public metadata only. Never obtains audio/video bytes.
const id=/^[0-9]{1,30}$/;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const game=/\b(?:EA(?:\s+SPORTS)?\s+FC(?:\s*\d+)?|FIFA|CLUBES\s+PRO|PRO\s+CLUBS)\b/i;
type Row=Record<string,unknown>;
export type TwitchDiscoveryJob={token:string;channelId:string;start:string;end:string;attempts:number};
export type TwitchArchiveCandidate={id:string;stream_id:string;title:string;created_at:string;estimated_end_at:string;football_title_hint:boolean};
type Result={outcome:'found'|'empty'|'partial';candidates:TwitchArchiveCandidate[]};
type Fetch=typeof fetch;
function object(value:unknown):Row {
 if(!value || typeof value!=='object' || Array.isArray(value)) throw new Error('Malformed metadata');
 return value as Row;
}
function date(value:unknown):number {
 if(typeof value!=='string' || !/(?:Z|[+-]\d\d:\d\d|[+-]\d\d)$/i.test(value)) throw new Error('Invalid timestamp');
 const t=Date.parse(value); if(!Number.isFinite(t)) throw new Error('Invalid timestamp'); return t;
}
function vodDuration(raw:unknown) {
 if(typeof raw!=='string') throw new Error('Invalid duration');
 const match=/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(raw);
 if(!match || !match.slice(1).some(Boolean)) throw new Error('Invalid duration');
 const ms=(Number(match[1]??0)*3600+Number(match[2]??0)*60+Number(match[3]??0))*1000;
 if(!Number.isSafeInteger(ms) || ms<=0 || ms>14*86400_000) throw new Error('Invalid duration');
 return ms;
}
function twitchId(value:unknown):string { if(typeof value!=='string' || !id.test(value)) throw new Error('Invalid Twitch ID'); return value; }
export function parseTwitchDiscoveryJob(value:unknown):TwitchDiscoveryJob {
 const row=object(value);
 const start=date(row.start),end=date(row.end);
 if(typeof row.token!=='string' || !uuid.test(row.token) || start>=end || end-start>2*86400_000
   || typeof row.attempts!=='number' || !Number.isInteger(row.attempts) || row.attempts<1 || row.attempts>3)
  throw new Error('Invalid discovery job');
 return {token:row.token,channelId:twitchId(row.channelId),start:new Date(start).toISOString(),
  end:new Date(end).toISOString(),attempts:row.attempts};
}
async function responseJson(response:Response) {
 if(!response.ok) throw new Error('Provider request failed');
 const raw=await response.text();
 if(raw.length>2_000_000) throw new Error('Provider response too large');
 return object(JSON.parse(raw));
}
export async function discoverTwitchArchives(config:{clientId:string;clientSecret:string},rawJob:unknown,request:Fetch=fetch):Promise<Result> {
 const job=parseTwitchDiscoveryJob(rawJob);
 if(!config.clientId || !config.clientSecret) throw new Error('Twitch app not configured');
 const signal=AbortSignal.timeout(18_000); // hard aggregate network deadline per claimed job
 const auth=await responseJson(await request('https://id.twitch.tv/oauth2/token',{
  method:'POST', redirect:'error', signal,headers:{'content-type':'application/x-www-form-urlencoded'},
  body:new URLSearchParams({client_id:config.clientId,client_secret:config.clientSecret,grant_type:'client_credentials'}),
 }));
 if(typeof auth.access_token!=='string' || !auth.access_token || auth.access_token.length>4096 ||
   typeof auth.expires_in!=='number' || auth.expires_in<30 || typeof auth.token_type!=='string' || auth.token_type.toLowerCase()!=='bearer')
  throw new Error('Malformed provider token');
 const headers={'Client-Id':config.clientId,'Authorization':'Bearer '+auth.access_token};
 const helix=async (endpoint:'streams'|'videos',params:Record<string,string>)=>{
  const result=await responseJson(await request('https://api.twitch.tv/helix/'+endpoint+'?'+new URLSearchParams(params),{
    method:'GET',redirect:'error',signal,headers,
  }));
  if(!Array.isArray(result.data)) throw new Error('Malformed provider rows');
  return {data:result.data.map(object),pagination:result.pagination===undefined?{}:object(result.pagination)};
 };
 const start=date(job.start),end=date(job.end);
 const live=await helix('streams',{user_id:job.channelId});
 const liveIds=new Set<string>();
 let liveOverlap=false;
 for(const row of live.data) if(row.user_id===job.channelId) {
  liveIds.add(twitchId(row.id));
  if(date(row.started_at)<end) liveOverlap=true;
 }
 const candidates=new Map<string,TwitchArchiveCandidate>(),seenCursors=new Set<string>();
 let cursor:string|undefined,more=false;
 for(let page=0;page<3;page++) {
  const result=await helix('videos',{user_id:job.channelId,type:'archive',sort:'time',first:'100',...(cursor?{after:cursor}:{})});
  for(const row of result.data) {
   if(row.user_id!==job.channelId || row.type!=='archive' || row.viewable!=='public') continue;
   const candidateId=twitchId(row.id),stream=twitchId(row.stream_id);
   if(liveIds.has(stream)) continue;
   const began=date(row.created_at),finish=began+vodDuration(row.duration);
   if(began>=end || finish<=start) continue;
   if(typeof row.title!=='string' || row.title.length>512) throw new Error('Malformed provider title');
   if(candidates.size>=100 && !candidates.has(candidateId)) {more=true;continue;}
   candidates.set(candidateId,{id:candidateId,stream_id:stream,title:row.title,created_at:new Date(began).toISOString(),
    estimated_end_at:new Date(finish).toISOString(),football_title_hint:game.test(row.title)});
  }
  const next=result.pagination.cursor;
  if(next===undefined || next===null || next==='') {cursor=undefined;break;}
  if(typeof next!=='string' || next.length>2048 || seenCursors.has(next)) throw new Error('Invalid provider cursor');
  seenCursors.add(next);cursor=next;
 }
 const values=Array.from(candidates.values()).sort((a,b)=>a.created_at.localeCompare(b.created_at)||a.id.localeCompare(b.id));
 return {outcome:cursor || more || liveOverlap?'partial':values.length?'found':'empty',candidates:values};
}

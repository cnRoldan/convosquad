import { useCallback, type ComponentProps } from 'react';
import { Body, Button, Card } from '@/components/ui';
import { t } from '@/features/i18n/runtime';
import { useResource } from '@/hooks/use-resource';
import { requireSupabase } from '@/lib/supabase';
import { MatchChatPanel } from './match-chat-panel';
import { mergeReviewedVideo } from './reviewed-video';
import { mergeArchivePlayers } from './archive-player-data';
import type { ChatDataset, ChatMatch, ChatStory, MatchType } from './match-chat';

type HistoryMatch = { id:string; at:string; type:string; club?:{score?:unknown;goals?:unknown}; opponents?:{score?:unknown;goals?:unknown;details?:{name?:string}}[] };
type Report = { startsAt:string; body:string };
const scored=(v:unknown)=>{
  const n=typeof v==='string'&&/^\d+$/.test(v)?Number(v):v;
  return typeof n==='number'&&Number.isSafeInteger(n)&&n>=0?n:null;
};
const matchTypes=['friendlyMatch','leagueMatch','playoffMatch'] as const;
const matchType=(v:unknown):MatchType|undefined=>matchTypes.find(type=>type===v);
const kind=(v:string)=>v==='friendlyMatch'?'Amistoso':v==='leagueMatch'?'Liga EA':v==='playoffMatch'?'Playoffs EA':'Partido EA';
export function ClubMatchChat({clubId,userId,timezone}:{clubId:string;userId:string;timezone:string}) {
  const load=useCallback(async ():Promise<ChatDataset>=>{
    // Same membership-scoped RPCs as Histórico and Crónicas. No service credentials.
    const client=requireSupabase();
    const [archive,chronicles,reviewed,...typed]=await Promise.all([
      client.rpc('read_ea_club_history',{p_club_id:clubId,p_offset:0}),
      client.rpc('list_published_club_chronicles',{p_club_id:clubId}),
      client.rpc('list_analyst_reviewed_video',{p_club_id:clubId}),
      // Each type is separately bounded to the RPC's 50-match page. A new
      // qualifier (e.g. "Y contando solo amistosos?") can compare that type's
      // latest available sample instead of replaying the recent mixed page.
      ...matchTypes.map(p_match_type=>client.rpc('read_ea_club_history',{p_club_id:clubId,p_offset:0,p_match_type})),
    ]);
    // A failed page is not an empty competition. Otherwise a ranking can
    // silently use just the friendly matches inside the mixed page.
    const historyError=[archive,...typed,reviewed].find(result=>result.error)?.error;
    if(historyError)throw historyError;
    const history=(data:unknown)=>(data as {matches?:HistoryMatch[]}|null)?.matches??[];
    const matches=[...new Map([...history(archive.data),...typed.flatMap(result=>history(result.data))].map(match=>[match.id,match] as const)).values()];
    const reports=chronicles.error?[]:(chronicles.data??[]) as Report[];
    const rows:ChatMatch[]=matches.filter(m=>m.id&&typeof m.at==='string').reverse().map(m=>{
      const rival=m.opponents?.length===1?m.opponents[0]:undefined;
      const a=scored(m.club?.score??m.club?.goals),b=scored(rival?.score??rival?.goals);
      const type=matchType(m.type);
      return {id:m.id,at:m.at,name:`${kind(m.type)} · ${rival?.details?.name??'Rival'}`,...(type?{matchType:type}:{}),...(a!==null&&b!==null?{final:{score:[a,b]}}:{})};
    });
    // Existing RPC is already membership/captain/premium scoped, read-only and
    // limits requests to twelve match IDs. Load unique recent fixtures in
    // bounded batches so type/position/rating rankings do not depend on AI availability.
    const ids=rows.map(row=>row.id).filter(id=>/^\d{1,30}$/.test(id));
    const batches=Array.from({length:Math.ceil(ids.length/12)},(_,index)=>ids.slice(index*12,index*12+12));
    const archivePlayers=await Promise.all(batches.map(p_match_ids=>client.rpc('read_analyst_scoped_archive',{p_club_id:clubId,p_match_ids})));
    // Do not turn a failed sheet batch into missing (or zero) player ratings.
    // The existing retry UI reloads the full dataset before answering.
    const playersError=archivePlayers.find(result=>result.error)?.error;
    if(playersError)throw playersError;
    const players=archivePlayers.flatMap(result=>Array.isArray(result.data)?result.data:[]);
    const stories:ChatStory[]=reports.filter(r=>typeof r.body==='string'&&typeof r.startsAt==='string').map(r=>{
      const [title,...parts]=r.body.split('\n\n');
      return {title:title||'Crónica',at:r.startsAt,text:parts.join('\n\n')||r.body};
    });
    return {matches:mergeReviewedVideo(mergeArchivePlayers(rows,players),reviewed.data),stories,timezone};
  },[clubId,timezone]);
  const model=useCallback(async(request:Parameters<NonNullable<ComponentProps<typeof MatchChatPanel>['model']>>[0],signal?:AbortSignal)=>{
    const {data,error}=await requireSupabase().functions.invoke('club-analyst',{body:{...request,clubId},...(signal?{signal}:{})});
    if(error)throw error;
    if(!data||typeof data.state!=='string')throw new Error('Analyst response invalid');
    if(data.state==='answer'&&(typeof data.answer?.text!=='string'||!Array.isArray(data.answer.sources)))throw new Error('Analyst response invalid');
    return data;
  },[clubId]);
  const result=useResource(`analyst-chat:${userId}:${clubId}`,load);
  if(result.error)return <Card><Body>{t('No se pudo cargar el archivo del club.')}</Body><Button label={t('Reintentar')} onPress={result.reload}/></Card>;
  return result.data?<MatchChatPanel data={result.data} model={model}/>:<Body>{t('Cargando…')}</Body>;
}

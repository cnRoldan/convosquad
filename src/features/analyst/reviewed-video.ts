import type { ChatCut, ChatMatch, ChatPlayer } from './match-chat';

const object=(o:unknown):Record<string,unknown>=>o!==null&&typeof o==='object'&&!Array.isArray(o)?o as Record<string,unknown>:{};
const count=(v:unknown):number|undefined=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:undefined;
const bounded=(s:unknown):s is string=>typeof s==='string'&&s.length>0&&s.length<=160;
const video=(s:unknown)=>typeof s==='string'&&/^[A-Za-z0-9_-]{11}$/.test(s)?s:undefined;
const teamKeys={xg:'xg',shots:'shots',possession:'possession_pct',interceptions:'interceptions',keyPasses:'key_passes',passes:'passes_attempted',tackles:'tackles_attempted'} as const;
const basicKeys={goals:'goles',assists:'asistencias',rating:'valoracion_ea',shots:'tiros',passes:'pases',tackles:'entradas',losses:'posesion_perdida',passAccuracy:'pases_precision_pct'} as const;
const advancedKeys={xg:'xg_sin_penaltis',interceptions:'intercepciones',keyPasses:'pases_clave',defensiveDuels:'duelos_defensivos_ganados',pressurePasses:'pases_completados_bajo_presion',passCompletions:'pases_completados',defensiveDuelsAttempted:'duelos_defensivos',pressurePassAttempts:'pases_bajo_presion'} as const;

// The four reviewed Wabi Sabi finals form a confirmed pilot session.
// Avoid grouping an entire competition/season by its display name.
const winterSession=(id:string)=>/^(267132618260498|267018948430483|267612066520215|267656071610156)$/.test(id);
const session=(id:string)=>winterSession(id)?{sessionId:'wabi-winter-cup-2026-12-20',sessionSize:4}:{};
export function mergeReviewedVideo(base:readonly ChatMatch[], records:unknown):ChatMatch[] {
  const matchById=new Map(base.map(row=>[row.id,{...row,...session(row.id)}]));
  const found=new Set<string>();
  for (const raw of Array.isArray(records)?records:[]) {
    const row=object(raw), e=object(row.evidence);
    if(!bounded(row.id)||typeof row.at!=='string'||!Number.isFinite(Date.parse(row.at))||!bounded(e.rival)) continue;
    const phase=row.stage==='full_time'?'final':row.stage==='half_time'?'half':null;
    if(!phase||found.has(row.id+'/'+phase))continue;
    const team:NonNullable<ChatCut['team']>={},rival:NonNullable<ChatCut['rival']>={};
    for(const [key,field] of Object.entries(teamKeys) as [keyof typeof teamKeys,string][]) {
      const pairs=object(object(e.team)[field]), a=count(pairs.team), b=count(pairs.opponent);
      if(a!==undefined)team[key]=a;
      if(b!==undefined)rival[key]=b;
    }
    const players:ChatPlayer[]=[];
    for(const rawPlayer of Array.isArray(e.players)?e.players:[]) {
      const player=object(rawPlayer);
      if(!bounded(player.player))continue;
      const stats:ChatPlayer['stats']={};
      const read=(fields:Record<string,string>, bag:unknown)=>{
        for(const [k,v] of Object.entries(fields)){
          const value=count(object(bag)[v]);
          if(value!==undefined)stats[k as keyof typeof stats]=value;
        }
      };
      read(basicKeys,player.basic);read(advancedKeys,player.advanced);
      const position=player.position??player.posicion;
      players.push({name:player.player,...(bounded(position)?{position}:{}),stats});
    }
    const existing=matchById.get(row.id);
    const [a,b]=Array.isArray(e.score)?e.score:[];
    const score=count(a)!==undefined&&count(b)!==undefined?[a as number,b as number] as const:undefined;
    const id=row.provider==='youtube'?video(row.video_id):undefined;
    const twitch=row.provider==='twitch'&&typeof row.video_id==='string'&&/^\d{1,30}$/.test(row.video_id)?row.video_id:undefined;
    const stageLabel=e.leg==='ida'?'Ida':e.leg==='vuelta'?'Vuelta':'Partido';
    const cup=bounded(e.competition)?e.competition:winterSession(row.id)?'Winter Cup':'Partido revisado';
    // The EA archive may report an administrative result and truncated counters.
    // In that case do not fill holes in the verified final with bogus zeros or
    // earlier EA values. Unknown metrics remain unknown, including goalkeeper saves.
    const archived=phase==='final'&&e.scoreConflict===true?[]:existing?.[phase]?.players??[];
    const merged=archived.length?archived.map(p=>{
      const candidates=players.filter(v=>v.name.toLowerCase()===p.name.toLowerCase());
      if(candidates.length!==1)return p;
      const reviewed=candidates[0]!;
      // EA position and rating are canonical for comparisons across archived fixtures.
      const position=p.position??reviewed.position;
      return {...p,...(position?{position}:{}),stats:{...p.stats,...reviewed.stats,...(p.stats.rating!==undefined?{rating:p.stats.rating}:{})}};
    }).concat(players.filter(v=>!archived.some(p=>p.name.toLowerCase()===v.name.toLowerCase()))):players;
    const sourceSecond=count(object(e.videoTimeline).sourceSecond);
    const reviewed:ChatCut={team,rival,players,...(score?{score}:{}),...(id?{source:'https://www.youtube.com/watch?v='+id}:twitch?{source:'https://www.twitch.tv/videos/'+twitch}:{}),
      ...(sourceSecond!==undefined&&Number.isSafeInteger(sourceSecond)?{sourceOffset:sourceSecond}:{})};
    const archive=phase==='final'&&e.scoreConflict===true?undefined:existing?.[phase];
    // Preserve unmerged readings for source-specific answers. A scoreboard
    // cut must never be treated as evidence of archive-only player metrics.
    const cut:ChatCut={...reviewed,players:merged,reviewed,...(archive?{archive}:{})};
    // Keep distinct full/half records. The reviewed final does not borrow incomplete cells from halftime.
    matchById.set(row.id,{...existing,id:row.id,at:row.at,name:cup+' · '+stageLabel+' · '+e.rival,...session(row.id),[phase]:cut});
    found.add(row.id+'/'+phase);
  }
  return [...matchById.values()].sort((a,b)=>a.at.localeCompare(b.at));
}

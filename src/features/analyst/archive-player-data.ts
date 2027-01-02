import type { ChatMatch, ChatPlayer } from './match-chat';

const record=(o:unknown):Record<string,unknown>=>o!==null&&typeof o==='object'&&!Array.isArray(o)?o as Record<string,unknown>:{};
const numeric=(v:unknown):number|undefined=>typeof v==='number'&&Number.isFinite(v)&&v>=0?v:undefined;
const keys={goals:'goles',assists:'asistencias',rating:'valoracion_ea',shots:'tiros',passes:'pases',passCompletions:'pases_completados',tackles:'entradas',tacklesWon:'entradas_ganadas_ea'} as const;

/** Only rows returned by the existing captain/premium-scoped archival RPC.
 * Do not fabricate unavailable metrics or derive a role from the player's name. */
export function mergeArchivePlayers(base:readonly ChatMatch[], records:unknown):ChatMatch[] {
  const byId=new Map<string,unknown>();
  const duplicates=new Set<string>();
  for(const entry of Array.isArray(records)?records:[]){
    const row=record(entry);
    if(typeof row.id!=='string') continue;
    if(byId.has(row.id))duplicates.add(row.id);
    byId.set(row.id,entry);
  }
  return base.map(m=>{
    const row=record(byId.get(m.id));
    if(duplicates.has(m.id)||!Array.isArray(row.players))return m;
    const players:ChatPlayer[]=[];
    for(const entry of row.players){
      const p=record(entry), name=typeof p.name==='string'?p.name.trim():'';
      if(!name||name.length>120)continue;
      const bag=record(p.stats),stats:ChatPlayer['stats']={};
      for(const [key,field] of Object.entries(keys)){
        const v=numeric(bag[field]);
        if(v!==undefined&&(key!=='rating'||(v>0&&v<=10)))stats[key as keyof typeof stats]=v;
      }
      if(stats.passCompletions!==undefined&&stats.passes!==undefined&&stats.passes>0&&stats.passCompletions<=stats.passes)stats.passAccuracy=100*stats.passCompletions/stats.passes;
      if(stats.tacklesWon!==undefined&&stats.tackles!==undefined&&stats.tacklesWon>stats.tackles)delete stats.tacklesWon;
      players.push({name,archived:true,...(typeof p.position==='string'?{position:p.position}:{}),stats});
    }
    return {...m,final:{...m.final,players}};
  });
}

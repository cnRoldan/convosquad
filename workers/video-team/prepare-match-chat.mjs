/** Build an offline QA snapshot from the same reviewed inputs as the cup
 * chronicle. The caller must not bundle the result into a public build. */
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {buildCupBrief,readTeamExport} from './chronicle.mjs';

export function prepareMatchChat(team,individual,options) {
  buildCupBrief(team,individual,options); // validates round, match, phase and score
  const fixtures=new Map();
  for(const cut of individual.partidos){
    const row=team.find(r=>r.ronda.toLowerCase()===cut.ronda&&r.partido.toLowerCase()===cut.partido&&r.tramo.toLowerCase()===cut.corte);
    const date=options.matchTimes?.[cut.id_ea];
    if(typeof date!=='string'||!Number.isFinite(Date.parse(date))) throw Error('Fecha del archivo sin verificar');
    const m=fixtures.get(cut.id_ea)??{id:cut.id_ea,name:`${cut.ronda} · ${cut.partido} · ${cut.rival}`,at:new Date(date).toISOString()};
    const stat=(raw,keys)=>Object.fromEntries(keys.flatMap(([field,key])=>{
      const v=raw?.[field];
      if(typeof v==='number'&&Number.isFinite(v)&&v>=0)return [[key,v]];
      if(typeof v==='string'&&/^\d+(?:\.\d+)?$/.test(v)&&Number.isFinite(Number(v)))return [[key,Number(v)]];
      return [];
    }));
    const keys=[['xG','xg'],['tiros','shots'],['posesion_pct','possession'],['intercepciones','interceptions'],['pases_clave','keyPasses']];
    const base=[['goles','goals'],['asistencias','assists'],['tiros','shots'],['pases','passes'],['entradas','tackles'],['valoracion_ea','rating']];
    m[cut.corte==='final'?'final':'half']={
      score:cut.marcador_wabi_primero.split('–').map(Number),
      team:stat(row,keys.map(([a,b])=>[a+'_wabi',b])),
      rival:stat(row,keys.map(([a,b])=>[a+'_rival',b])),
      ...(row.fuente_resumen?{source:row.fuente_resumen}:{}),
      players:cut.jugadores.map(p=>({name:p.jugador,stats:{...stat(p,base),
        ...stat(p.detalle,[['xg_sin_penaltis','xg'],['intercepciones','interceptions'],['pases_clave','keyPasses']]),
      }})),
    };
    fixtures.set(cut.id_ea,m);
  }
  return {timezone:options.timezone??'Europe/Madrid',matches:[...fixtures.values()]};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const [a,b,c]=await Promise.all(process.argv.slice(2,5).map(f=>readFile(f,'utf8')));
  console.log(JSON.stringify(prepareMatchChat(readTeamExport(a),JSON.parse(b),JSON.parse(c))));
}

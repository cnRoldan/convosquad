import {analystInstructionAllowed,analystQuestionAllowed,ANALYST_SCOPE_REFUSAL} from '../../../supabase/functions/_shared/analyst-scope.ts';
export {ANALYST_SCOPE_REFUSAL};
/** Read-only pilot. Missing video metrics are not inferred from a story. */
export type Metric = 'score'|'xg'|'shots'|'possession'|'interceptions'|'keyPasses'|'goals'|'assists'|'passes'|'tackles'|'rating'|'losses'|'passAccuracy'|'defensiveDuels'|'pressurePasses'|'passCompletions'|'tacklesWon';
type Measured = Exclude<Metric,'score'>;
type Stats = Partial<Record<Measured|'defensiveDuelsAttempted'|'pressurePassAttempts',number>>;
export type ChatPlayer = { name:string; position?:string; archived?:true; stats:Stats };
type EvidenceCut = { score?: readonly [number,number]; team?:Stats; rival?:Stats; players?:readonly ChatPlayer[]; source?:string; sourceOffset?:number };
export type ChatCut = EvidenceCut & { reviewed?:EvidenceCut; archive?:EvidenceCut };
type EvidenceMode='video'|'archive';
export type MatchType = 'friendlyMatch'|'leagueMatch'|'playoffMatch';
export type ChatMatch = { id:string; name:string; at:string; matchType?:MatchType; sessionId?:string; sessionSize?:number; final?:ChatCut; half?:ChatCut };
export type ChatStory = { title:string; at:string; text:string; matchIds?:readonly string[] };
export type ChatDataset = { matches:readonly ChatMatch[]; stories?:readonly ChatStory[]; timezone:string; demo?:boolean };
export type Focus = { matchIds?:readonly string[]; phase?:'final'|'half'; metric?:Metric; names?:readonly string[]; story?:boolean; progression?:boolean; performance?:Role|'all'; matchType?:MatchType; latestRanking?:true; rankingDirection?:'high'|'low'; unfilteredMatchIds?:readonly string[]; evidenceMode?:EvidenceMode };
export type Answer = { text:string; sources:readonly {label:string; url?:string}[]; focus:Focus; outOfScope?:true; direct?:true };
const labels:Record<Metric,string> = {
  score:'marcador',xg:'xG',shots:'tiros',possession:'posesión',interceptions:'intercepciones',keyPasses:'pases clave',
  goals:'goles',assists:'asistencias',passes:'pases intentados',tackles:'entradas intentadas',rating:'valoración de EA',losses:'pérdidas de posesión',passAccuracy:'acierto de pase',defensiveDuels:'duelos defensivos ganados',pressurePasses:'pases completados bajo presión',passCompletions:'pases completados',tacklesWon:'entradas ganadas',
};
const clean=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const number=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
const fmt=(n:number)=>n.toLocaleString('es-ES',{maximumFractionDigits:2});
const cutLabel=(p:'half'|'final')=>p==='half'?'Descanso':'Final';
// Only the canonical URLs produced from independently validated provider IDs.
const videoUrl=(url:string|undefined)=>url&&/^https:\/\/www\.(?:youtube\.com\/watch\?v=[A-Za-z0-9_-]{11}|twitch\.tv\/videos\/\d{1,30})$/.test(url)?url:undefined;
const requestedEvidence=(q:string):EvidenceMode|undefined=>{
  if (/\b(?:segun (?:el )?video|sin (?:los )?(?:datos (?:de |del )?|archivo (?:de )?)ea|(?:solo|solamente|unicamente) (?:a partir del? |desde |con |del |el |de |visualizando |viendo )*(?:el )?video|solo (?:la )?grabacion)\b/.test(q))return 'video';
  if (/\b(?:solo|solamente|unicamente|segun) (?:el |los )?(?:datos de |archivo (?:de )?)ea\b|\b(?:solo|solamente|unicamente) (?:el )?archivo\b/.test(q))return 'archive';
};
const evidenceCut=(c:ChatCut|undefined,mode:EvidenceMode|undefined):ChatCut|undefined=>{
  if(!c||!mode)return c;
  if(mode==='video')return c.reviewed??(videoUrl(c.source)?c:undefined);
  return c.reviewed?c.archive:!c.source?c:undefined;
};
const sourceLabel=(m:ChatMatch,phase:'half'|'final')=>m.name+' · '+cutLabel(phase);
const metricSource=(m:ChatMatch,c:ChatCut,phase:'half'|'final',mode?:EvidenceMode)=>{
  const url=videoUrl(c.source);
  const label=sourceLabel(m,phase);
  const offset=c.sourceOffset;
  const time=number(offset)&&Number.isSafeInteger(offset)?' · vídeo '+Math.floor(offset/60)+':'+String(offset%60).padStart(2,'0'):'';
  return {label:mode==='archive'?'Archivo EA · '+label:mode==='video'||c.reviewed||url?'Vídeo revisado · '+label+time:label,...(url?{url}:{})};
};
function playerMetricOrigin(c:ChatCut,p:ChatPlayer,key:keyof Stats):'video'|'archive'|undefined{
  if(!number(p.stats[key]))return;
  if(!c.reviewed)return p.archived?'archive':c.source?'video':undefined;
  const candidates=c.reviewed.players?.filter(v=>v.name.toLowerCase()===p.name.toLowerCase())??[];
  const archived=c.archive?.players?.find(v=>v.name.toLowerCase()===p.name.toLowerCase());
  // The merged rating deliberately retains the original EA rating.
  if(key==='rating'&&number(archived?.stats.rating))return 'archive';
  if(candidates.length===1&&number(candidates[0]?.stats[key]))return 'video';
  if(number(archived?.stats[key]))return 'archive';
}
function playerSources(m:ChatMatch,c:ChatCut,p:ChatPlayer,keys:readonly (keyof Stats)[],phase:'half'|'final',mode?:EvidenceMode):Answer['sources']{
  const label=sourceLabel(m,phase);
  if(mode==='archive')return [{label:'Archivo EA · '+label}];
  if(mode==='video'||!c.reviewed)return [p.archived&&!c.source?{label:'Archivo EA · '+label}:metricSource(m,c,phase,mode)];
  const origins=keys.map(key=>playerMetricOrigin(c,p,key));
  return [...(origins.includes('video')?[metricSource(m,c,phase)]:[]),...(origins.includes('archive')?[{label:'Archivo EA · '+label}]:[])];
}
const sameOrigin=(c:ChatCut,p:ChatPlayer,a:keyof Stats,b:keyof Stats)=>playerMetricOrigin(c,p,a)===playerMetricOrigin(c,p,b);
const uniqueSources=(sources:Answer['sources']):Answer['sources']=>[...new Map(sources.map(s=>[s.label+'|'+(s.url??''),s])).values()];
const matchPhrase=(x:string, name:string)=>x && (' '+name+' ').includes(' '+x+' ');
const lastDate=(date:string,timezone:string)=>new Intl.DateTimeFormat('sv-SE',{
  timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit',
}).format(new Date(date));
const priorDay=(date:Date,timezone:string)=>{
  const midnight=new Date(lastDate(date.toISOString(),timezone)+'T00:00:00Z');
  midnight.setUTCDate(midnight.getUTCDate()-1);
  return midnight.toISOString().slice(0,10);
};
const metricOf=(q:string):Metric|undefined=>{
  if (/bajo presion/.test(q))return 'pressurePasses';
  if (/duelos defensivos|defendio mejor|mejor defendio/.test(q))return 'defensiveDuels';
  if (/precision|acierto|porcentaje de pase/.test(q))return 'passAccuracy';
  if (/perdid/.test(q))return 'losses';
  if (/intercep|cortes defensivos/.test(q))return 'interceptions';
  if (/pases? clave|ocasiones creadas/.test(q))return 'keyPasses';
  if (/\bxg\b|goles esperados/.test(q))return 'xg';
  if (/posesion/.test(q))return 'possession';
  if (/\btiros?\b|remat|dispar/.test(q))return 'shots';
  if (/asisten/.test(q))return 'assists';
  if (/pases? (?:completados|acertados|completo|acerto)|(?:completo|acerto) (?:mas )?pases/.test(q))return 'passCompletions';
  if (/\bpases?\b/.test(q))return 'passes';
  if (/entradas? (?:ganadas|con exito)|(?:gano|ganaron) (?:mas )?entradas/.test(q))return 'tacklesWon';
  if (/entradas?/.test(q))return 'tackles';
  if (/nota|valoracion/.test(q))return 'rating';
  if (/\bgoles?\b|marc[oae]|anot/.test(q)&&!/marcador/.test(q))return 'goals';
  if (/result|marcador|como (?:qued|nos fue)|ganamos|perdimos/.test(q))return 'score';
};
type Role='midfielder'|'defender'|'forward'|'goalkeeper';
const roleNames:Record<Role,string>={midfielder:'centrocampistas',defender:'defensas',forward:'delanteros',goalkeeper:'porteros'};
const matchTypeName:Record<MatchType,string>={friendlyMatch:'amistosos',leagueMatch:'Liga EA',playoffMatch:'Playoffs EA'};
const requestedMatchType=(q:string):MatchType|undefined=>{
  // Do not infer a competition from its display name. These words select the
  // canonical EA match type, which survives merging the reviewed video data.
  if(/\b(?:sin|excepto|no) amistosos?\b/.test(q))return undefined;
  const found:MatchType[]=[];
  if(/\bamistosos?\b/.test(q))found.push('friendlyMatch');
  if(/\bliga ea\b/.test(q))found.push('leagueMatch');
  if(/\bplayoffs? ea\b/.test(q))found.push('playoffMatch');
  return found.length===1?found[0]:undefined;
};
const requestedRole=(q:string):Role|undefined=>{
  if(/\b(?:centrocampistas?|mediocentros?|mediocampo|centro del campo|midfielders?)\b/.test(q))return 'midfielder';
  if(/\b(?:defensas?|defensor(?:es)?|defenders?)\b/.test(q))return 'defender';
  if(/\b(?:delanteros?|atacantes?|forwards?|strikers?)\b/.test(q))return 'forward';
  if(/\b(?:porteros?|guardametas?|goalkeepers?)\b/.test(q))return 'goalkeeper';
};
const actualRole=(position:string|undefined):Role|undefined=>{
  const p=clean(position??'');
  if(/^(?:midfielder|midfield|centrocampista|mediocentro|mc|mcd|mco|mvi|mvd|mi|md|moi|mod|cm|cdm|cam|lm|rm)$/.test(p))return 'midfielder';
  if(/^(?:defender|defensa|central|lateral|dci|dcd|li|ld|cb|lb|rb|lwb|rwb)$/.test(p))return 'defender';
  if(/^(?:forward|delantero|striker|dc|ei|ed|st|lw|rw|cf)$/.test(p))return 'forward';
  if(/^(?:goalkeeper|portero|por|gk)$/.test(p))return 'goalkeeper';
};
function rankPerformance(matches:readonly ChatMatch[], role:Role|undefined, phase:'half'|'final', focus:Focus, lower:boolean, latest:boolean, requested:readonly string[]=[]):Answer {
  const stats=new Map<string,{name:string;ratings:number[];goals:number[];assists:number[];passes:number;completed:number;paired:number;tacklesWon:number;tacklesMeasured:number;matches:Set<string>}>();
  for(const m of matches)for(const p of m[phase]?.players??[]){
    if(m[phase]?.players?.some(other=>other.archived)&&!p.archived)continue;
    if(role&&actualRole(p.position)!==role)continue;
    const rating=p.stats.rating;
    if(!number(rating)||rating<=0||rating>10)continue;
    const key=p.name.toLowerCase(),row=stats.get(key)??{name:p.name,ratings:[],goals:[],assists:[],passes:0,completed:0,paired:0,tacklesWon:0,tacklesMeasured:0,matches:new Set<string>()};
    if(row.matches.has(m.id))continue;
    row.matches.add(m.id);row.ratings.push(rating);
    if(number(p.stats.goals))row.goals.push(p.stats.goals);
    if(number(p.stats.assists))row.assists.push(p.stats.assists);
    if(number(p.stats.passes)&&number(p.stats.passCompletions)&&p.stats.passCompletions<=p.stats.passes&&sameOrigin(m[phase]!,p,'passes','passCompletions')){row.passes+=p.stats.passes;row.completed+=p.stats.passCompletions;row.paired++;}
    if(number(p.stats.tacklesWon)){row.tacklesWon+=p.stats.tacklesWon;row.tacklesMeasured++;}
    stats.set(key,row);
  }
  const ranking=[...stats.values()].map(row=>({...row,average:row.ratings.reduce((a,b)=>a+b,0)/row.ratings.length}));
  const min=matches.length>=3?3:1;
  const eligible=ranking.filter(row=>row.matches.size>=min).sort((a,b)=>(lower?a.average-b.average:b.average-a.average)||b.matches.size-a.matches.size||a.name.localeCompare(b.name));
  if(!eligible.length)return {text:'No tengo suficientes valoraciones verificadas'+(role?' de '+roleNames[role]:'')+' en esos partidos para elegir con fundamento.',sources:[],focus,direct:true};
  const top=eligible[0]!;
  const ties=eligible.filter(x=>Math.abs(x.average-top.average)<1e-8);
  const describe=(r:typeof top)=>`${r.name}: ${fmt(r.average)}/10 de valoración media en ${r.matches.size} ${r.matches.size===1?'partido':'partidos'}`+
    (r.goals.length===r.matches.size&&r.assists.length===r.matches.size?`, ${r.goals.reduce((a,b)=>a+b,0)} goles y ${r.assists.reduce((a,b)=>a+b,0)} asistencias`: '')+'.';
  const chosen=ranking.filter(r=>requested.some(name=>name.toLowerCase()===r.name.toLowerCase()));
  const headline=requested.length?`Valoración de ${requested.join(' y ')}${role?' como '+roleNames[role]:''}.`:ties.length>1?`Empate entre ${ties.map(r=>r.name).join(' y ')} en la ${lower?'menor':'mayor'} nota media de EA.`:`${top.name} tiene la ${lower?'menor':'mayor'} valoración media de EA${role?' entre los '+roleNames[role]:''}.`;
  const selectedTop=requested.length?chosen[0]:top;
  const detail=selectedTop?[selectedTop.paired===selectedTop.matches.size&&selectedTop.passes>0?`${selectedTop.name} completó ${selectedTop.completed}/${selectedTop.passes} pases (${fmt(100*selectedTop.completed/selectedTop.passes)} %).`:'',selectedTop.tacklesMeasured===selectedTop.matches.size?`Ganó ${selectedTop.tacklesWon} entradas.`:''].filter(Boolean).join(' '):'';
  const ratedMatches=new Set(ranking.flatMap(row=>[...row.matches])).size;
  const type=focus.matchType?' · solo '+matchTypeName[focus.matchType]:'';
  const window=(latest?`Muestra de los últimos ${matches.length} encuentros disponibles`:`Muestra de ${matches.length} encuentros seleccionados por la pregunta`)+type;
  return {text:[headline,`${window}; ${role?'solo actuaciones en esa posición':'solo actuaciones con nota'}${min>1?' (mínimo tres partidos con nota)':''}.${ratedMatches<matches.length?` Hay datos comparables en ${ratedMatches}/${matches.length} encuentros.`:''}`,...(requested.length?chosen:eligible.slice(0,3)).map(describe),...(requested.length&&!chosen.length?['No figura una valoración verificable en esa posición.']:[]),...(detail?[detail]:[]),'La nota media orienta el rendimiento, pero no mide por sí sola el aporte táctico; las muestras pueden ser de tamaños distintos.'].join('\n'),sources:[{label:`${focus.evidenceMode==='video'?'Vídeo revisado':focus.evidenceMode==='archive'?'Archivo EA':'Archivo y fichas verificadas'} · ${matches.length} ${matches.length===1?'partido':'partidos'} · ${cutLabel(phase)}${type}`}],focus,direct:true};
}
/** Two named players are a comparison, not a club-wide ranking. Count only
 * verified appearances in the requested role, and keep coverage per metric. */
function comparePair(matches:readonly ChatMatch[],role:Role,phase:'half'|'final',focus:Focus,metric:Metric|undefined,mode:EvidenceMode|undefined,timezone:string):Answer {
  const keys:Measured[]=metric&&metric!=='score'?[metric]:['rating','goals','assists','shots'];
  const names=focus.names??[];
  const row=names.map(name=>{
    const seen=new Set<string>();
    const appearances=matches.flatMap(m=>{
      const c=m[phase];
      const players=c?.players?.filter(p=>p.name.toLowerCase()===name.toLowerCase()&&actualRole(p.position)===role)??[];
      if(!c||players.length!==1||seen.has(m.id))return [];
      seen.add(m.id);
      return [{m,c,p:players[0]!}];
    });
    const measured=(key:Measured)=>appearances.filter(({p})=>number(p.stats[key])&&(key!=='rating'||(p.stats[key]!>0&&p.stats[key]!<=10)));
    const full=(key:Measured)=>appearances.length>0&&measured(key).length===appearances.length;
    const total=(key:Measured)=>measured(key).reduce((sum,{p})=>sum+p.stats[key]!,0);
    const average=(key:Measured)=>full(key)?total(key)/appearances.length:undefined;
    const detail=(key:Measured)=>{
      const count=measured(key).length;
      if(!count)return labels[key]+': sin dato';
      const mean=key==='rating'||key==='passAccuracy'||key==='possession';
      const unit=key==='rating'?'/10':key==='passAccuracy'||key==='possession'?' %':'';
      const value=mean?total(key)/count:total(key);
      return labels[key]+': '+fmt(value)+unit+(!mean&&appearances.length>1?' ('+fmt(value/count)+' p.p. con dato)':'')+(count<appearances.length?' ['+count+'/'+appearances.length+' con dato]':'');
    };
    return {name,appearances,full,average,total,detail};
  });
  const title='Comparativa · '+roleNames[role]+(focus.matchType?' · solo '+matchTypeName[focus.matchType]:'')+
    ' · '+cutLabel(phase).toLowerCase()+' · '+(focus.latestRanking?'últimos ':'')+matches.length+' partidos disponibles del club';
  const lines=row.map(r=>r.name+': '+r.appearances.length+' '+(r.appearances.length===1?'partido':'partidos')+' en esa posición.'+
    (r.appearances.length?' '+keys.map(r.detail).join('; ')+'.':' Sin actuaciones verificadas.'));
  const [a,b]=row;
  let conclusion='No saco un ganador global: faltan datos comparables o la muestra es pequeña.';
  if(a&&b&&row.every(r=>r.appearances.length>=3&&keys.every(r.full))){
    if(metric&&metric!=='score'){
      const av=a.average(metric)!,bv=b.average(metric)!;
      if(Math.abs(av-bv)<1e-8)conclusion='Empate en la media por partido de '+labels[metric]+'.';
      else if(metric==='losses')conclusion=(av<bv?a.name:b.name)+' registra menos pérdidas por partido.';
      else conclusion=(av>bv?a.name:b.name)+' registra una media superior de '+labels[metric]+'. No equivale por sí sola a mejor rendimiento global.';
    }else if(!metric){
      const ar=a.average('rating')!,br=b.average('rating')!;
      const ag=a.average('goals')!+a.average('assists')!,bg=b.average('goals')!+b.average('assists')!;
      if(role==='forward'&&((ar>br&&ag>bg)||(br>ar&&bg>ag)))conclusion=(ar>br?a.name:b.name)+' destaca en esta muestra: mejor nota media y más aportaciones de gol (goles + asistencias) por partido.';
      else if(ar!==br)conclusion=(ar>br?a.name:b.name)+' tiene mejor nota media de EA; no basta para decidir quién cumple mejor todas las funciones de su posición.';
      else conclusion='Empate en nota media de EA.';
    }
  }
  const sources=uniqueSources(row.flatMap(r=>r.appearances.flatMap(({m,c,p})=>{const measured=keys.filter(k=>number(p.stats[k]));return measured.length?playerSources(m,c,p,measured,phase,mode):[];})));
  const dates=row.filter(r=>r.appearances.length>=2&&new Set(r.appearances.map(({m})=>lastDate(m.at,timezone))).size===1);
  const caveat='Las muestras pueden tener diferentes rivales y tamaños; no demuestran causalidad.'+(dates.length?' Las actuaciones de '+dates.map(r=>r.name).join(' y ')+' se concentran en una sola fecha.':'');
  return {text:[title,...lines,conclusion,caveat].join('\n'),sources,focus,direct:true};
}
type AnswerOptions={selectedId?:string; previous?:Focus; instruction?:string; now?:Date; scopeOnly?:boolean};
export function answerMatchChat(data:ChatDataset, question:string, options:AnswerOptions={}):Answer {
  const q=clean(question),mode=requestedEvidence(q)??(/^(?:y\b|entonces\b|tambien\b|lo mismo\b)/.test(q)?options.previous?.evidenceMode:undefined);
  const answer=answerFromData(data,question,options,mode);
  // Never send an explicit source-restricted turn through the mixed-source AI
  // fallback. The already-loaded verified cut is the only allowed evidence.
  return mode&&!answer.outOfScope?{...answer,focus:{...answer.focus,evidenceMode:mode},direct:true}:answer;
}
function answerFromData(data:ChatDataset, question:string, options:AnswerOptions,mode?:EvidenceMode):Answer {
  const q=clean(question), previous=options.previous;
  const no=(text:string,focus:Focus={}):Answer=>({text,sources:[],focus});
  if (!q) return no('Escribe una pregunta sobre el club.');
  const knownNames=data.matches.flatMap(m=>[m.name,...(m.final?.players??[]).map(p=>p.name),...(m.half?.players??[]).map(p=>p.name)]);
  const hasContext=!!(previous?.matchIds?.length||previous?.metric||previous?.names?.length||previous?.story||previous?.progression);
  const sourceRefinement=!!(hasContext&&mode&&/^(?:y |entonces )?(?:(?:solo|solamente|unicamente|segun) (?:a partir del? |desde |con |del |el |de |los |datos de |archivo de )*(?:video|archivo|ea)|sin (?:los )?datos de ea)$/.test(q));
  if((!analystQuestionAllowed(question,knownNames,hasContext)&&!sourceRefinement)||!analystInstructionAllowed(options.instruction??''))
    return {text:ANALYST_SCOPE_REFUSAL,sources:[],focus:previous??{},outOfScope:true};
  // A bounded static query engine, not a general LLM. Avoid producing results
  // for questions outside supported evidence/metrics.
  const unsupported = /\b(?:ppda|xga|mapas? de calor|x a|xa|duelos(?! defensivos)|paradas|bloqueos|despejes)\b/.test(q);
  if (!options.scopeOnly && unsupported) {
    return no('Todavía no puedo consultar esa métrica de forma fiable aquí. No la voy a deducir de otra cifra.',previous);
  }
  const previousGames=/\b(?:esos|estos|aquellos|los mismos) (?:\w+ )?partidos\b/.test(q);
  const explicitType=requestedMatchType(q);
  const follow=sourceRefinement||previousGames||/^(?:y\b|entonces\b|tambien\b|lo mismo\b)/.test(q)||!!(previous&&explicitType&&/^(?:contando|solo|solamente|unicamente)\b/.test(q));
  const clearType=follow&&!explicitType&&/\b(?:todos los (?:partidos|tipos)|sin filtro)\b/.test(q);
  const matchType=explicitType??(follow&&!clearType?previous?.matchType:undefined);
  const newTypeSelection=!!(explicitType||clearType);
  const phase=/descanso|primera parte/.test(q)?'half':/final|partido completo/.test(q)?'final':follow?previous?.phase??'final':'final';
  if (/segunda parte|prorroga/.test(q))return no('Aún no puedo aislar ese tramo. Puedes preguntar por el descanso o el final.',previous);
  const metric=metricOf(q)??(follow?previous?.metric:undefined);
  const wantsStory=/cronica|articulo|se publico/.test(q)||(follow&&previous?.story&&!metric);
  const explicitRole=requestedRole(q);
  const role=explicitRole??(follow&&previous?.performance!=='all'?previous?.performance:undefined);
  const ordered=[...data.matches].filter(m=>Number.isFinite(Date.parse(m.at))).sort((a,b)=>a.at.localeCompare(b.at));
  const names=[...new Set(ordered.flatMap(m=>[...(m.final?.players??[]),...(m.half?.players??[])].map(p=>p.name)))];
  const aliases:Record<string,string[]>={manoliko91:['manu','manoliko'],hiimselu:['selu'],'mazo negro31':['mazo','mazo negro'],'yung-bio31':['yung','junior']};
  const directNames=names.filter(name=>[name,...(aliases[name.toLowerCase()]??[])].some(n=>matchPhrase(clean(n),q)));
  const named=directNames.length?directNames:follow?previous?.names??[]:[];
  // Inherit the previous ranking only for genuine refinements. A different
  // question (e.g. "¿Y por qué?") must not replay the old deterministic answer.
  const refineRanking=!!(follow&&previous?.performance&&!/\b(?:por que|explica|explicame|que opinas)\b/.test(q)&&(newTypeSelection||sourceRefinement||explicitRole||directNames.length||previousGames||
    /\b(?:ayer|hoy|anoche|noche|vuelta|ida|descanso|final|ultim[oa]s?|mejor|peor|mejores|peores|mayor|menor)\b|\d{4} \d{2} \d{2}/.test(q)));
  const performanceRanking=!!(!wantsStory&&(!metric||metric==='rating')&&(refineRanking||
    /\b(?:mejor|peor|mejores|peores|mayor|menor|destac\w*)\b/.test(q)&&(/\b(?:quien|quienes|cual|ranking|rendimiento|jugador|jugadores|nota|valoracion)\b/.test(q)||!!role)));
  const pairIntent=!!(role&&!wantsStory&&(performanceRanking||/\bcompar\w*\b/.test(q)||metric||follow&&previous?.names?.length===2));
  // An explicit choice between names must never silently become a ranking of
  // everyone or a comparison with an inherited unrelated player.
  if(pairIntent&&(/\b(?:o|vs|versus)\b/.test(q)||(/\b(?:compar\w*|entre)\b/.test(q)&&/\by\b/.test(q)))&&directNames.length<2)
    return {...no('No encuentro los dos jugadores. Indica los nombres con los que aparecen en las fichas del club.',previous),direct:true};
  const namedPair=!!(pairIntent&&named.length===2);
  let selected=ordered.filter(m=>matchPhrase(clean(m.name),q));
  const askedRival=clean(question.split(',')[0]??question).match(/\b(?:contra|ante) (.+?)(?: (?:ayer|en (?:la|el)|al descanso|a la vuelta)|$)/)?.[1];
  const directFixture = selected.length > 0;
  if (!selected.length&&askedRival) {
    selected=ordered.filter(m=>matchPhrase(askedRival,clean(m.name)));
    if (!selected.length) return no('No encuentro a ese rival en los partidos disponibles.',previous);
  }
  const suppliedDate=question.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0];
  const explicitDay=suppliedDate??(/\b(?:ayer|anoche)\b/.test(q)?priorDay(options.now??new Date(),data.timezone):/\bhoy\b/.test(q)?lastDate((options.now??new Date()).toISOString(),data.timezone):undefined);
  const sessionQuery=/\bnoche\b|toda la jornada/.test(q);
  const allGames=/todos los partidos/.test(q);
  const globalQuery=/\bglobal\b/.test(q);
  const all=sessionQuery||allGames||previousGames||globalQuery;
  const leg=/\bida\b/.test(q)?'ida':/\bvuelta\b/.test(q)?'vuelta':undefined;
  const cup=/winter cup/.test(q);
  if(cup)selected=(selected.length?selected:ordered).filter(m=>/winter cup/i.test(m.name));
  const archiveScope=options.selectedId?[options.selectedId]:[];
  const namedFixture=!!(askedRival||directFixture||leg||cup);
  if (!performanceRanking&&(globalQuery||allGames)&&!namedFixture&&!sessionQuery&&!explicitDay&&!options.selectedId&&!(follow&&previous?.matchIds?.length))
    return no('¿De qué convocatoria, torneo o fecha quieres el conjunto de partidos?',previous);
  const storyQuery=explicitDay
    ? q.replace(/ (?:de |del )?(?:ayer|\d{4} \d{2} \d{2})$/, '')
    : q;
  const storyOnly=/^(?:(?:que (?:dice|cuenta) |cual es |(?:dame|muestrame|lee) )?(?:la |el )?(?:ultima |ultimo )?(?:cronica|articulo)(?: publicad[ao])?)$/.test(storyQuery);
  // Only an explicitly unscoped request may show the latest publication.
  const unscopedStory=storyOnly&&!namedFixture&&!options.selectedId&&!follow;
  if (!selected.length&&!cup) selected=ordered.filter(m=>archiveScope.includes(m.id));
  if (leg && !selected.some(m=>matchPhrase(leg,clean(m.name))) && !askedRival) selected=ordered;
  if (leg) selected=selected.filter(m=>matchPhrase(leg,clean(m.name)));
  // A type-only refinement of an implicit latest ranking selects the latest
  // available matches of the newly requested type, not a subset of the old
  // mixed fifty. Explicit date/rival/session selections keep their exact window.
  const refreshLatest=!!(follow&&previous?.latestRanking&&newTypeSelection&&!previousGames&&!namedFixture&&!explicitDay&&!sessionQuery);
  const inherited=!refreshLatest&&!namedFixture&&!explicitDay&&follow&&previous?.matchIds?.length;
  if (inherited) {
    const ids=newTypeSelection&&!previousGames?previous!.unfilteredMatchIds??previous!.matchIds!:previous!.matchIds!;
    selected=ordered.filter(m=>ids.includes(m.id));
  }
  const requestedCount=previousGames&&q.match(/\b(?:esos|estos|aquellos|los mismos) (dos|tres|cuatro|cinco|seis|[2-9]) partidos\b/)?.[1];
  const countWords:Record<string,number>={dos:2,tres:3,cuatro:4,cinco:5,seis:6};
  if(requestedCount&&inherited&&(countWords[requestedCount]??Number(requestedCount))!==selected.length)
    return no('No tengo confirmado ese conjunto de partidos. ¿Qué convocatoria o torneo quieres analizar?',previous);
  if (previousGames&&!inherited&&!namedFixture)
    return no('¿A qué partidos te refieres? Indica el torneo o el rival para confirmar el grupo.',previous);
  if (sessionQuery&&!inherited) {
    // "La noche" is not the calendar date of the last match. Only use
    // a verified session association; never pull unrelated games across midnight.
    const candidates=namedFixture||options.selectedId?selected:ordered;
    const groups=new Map<string,ChatMatch[]>();
    for(const m of ordered)if(m.sessionId)groups.set(m.sessionId,[...(groups.get(m.sessionId)??[]),m]);
    const matchesDate=(g:ChatMatch[])=>!explicitDay||lastDate(g[0]!.at,data.timezone)===explicitDay;
    const groupIds=new Set(candidates.filter(m=>m.sessionId&&matchesDate(groups.get(m.sessionId)!)).map(m=>m.sessionId!));
    const newest=candidates.at(-1);
    const groupId=explicitDay
      ? groupIds.size===1?[...groupIds][0]:undefined
      : newest?.sessionId;
    if(!groupId||(namedFixture&&groupIds.size!==1))
      return no('No tengo una sesión confirmada para esa noche. ¿Qué convocatoria o torneo quieres analizar?',previous);
    const group=groups.get(groupId)!;
    if(group.some(m=>m.sessionSize!==undefined&&m.sessionSize!==group.length))
      return no('La sesión está identificada, pero faltan partidos en los datos disponibles. No puedo dar el total de la noche.',previous);
    selected=namedFixture?group.filter(m=>candidates.some(x=>x.id===m.id)):group;
  } else if (explicitDay) {
    selected=(selected.length?selected:ordered).filter(m=>lastDate(m.at,data.timezone)===explicitDay);
  }
  const roleMetricRanking=!!(role&&metric&&metric!=='score'&&/\b(?:quien|quienes|cual|mejor|mayor|mas|menos|ranking)\b/.test(q));
  const latestRanking=(performanceRanking||roleMetricRanking||namedPair)&&!selected.length&&!explicitDay&&!leg&&!cup&&!inherited&&!sessionQuery&&!/\b(?:ultimo|ultima) partido\b/.test(q);
  const typeMatches=(m:ChatMatch)=>!matchType||m.matchType===matchType;
  let unfilteredMatchIds:readonly string[]|undefined;
  if(latestRanking){
    selected=ordered.filter(typeMatches).slice(-50);
  } else {
    if (!selected.length&&!explicitDay&&!leg&&!cup&&!inherited&&!sessionQuery) {
      const newest=ordered.filter(typeMatches).at(-1);
      selected=newest?[newest]:[];
    }
    // Preserve the pre-filter IDs of an explicit date/rival/session so another
    // type qualifier can switch filters without permanently narrowing the group.
    if(matchType&&!previousGames)unfilteredMatchIds=inherited&&!newTypeSelection?previous?.unfilteredMatchIds??selected.map(m=>m.id):selected.map(m=>m.id);
    // For "esos cuatro partidos" the group must remain exactly what was named.
    selected=selected.filter(typeMatches);
  }
  if (!wantsStory&&(leg||askedRival)&&selected.length>1&&!all&&!explicitDay) return no('Hay más de un partido con ese tramo de la eliminatoria. Elige el partido o indica el rival.');
  const progression=!metric&&named.length===1&&(/empeor|mejor|progres|evoluc/.test(q)||(follow&&previous?.progression));
  const lower=/\b(?:peor|peores|menor)\b/.test(q)||!!(refineRanking&&!/\b(?:mejor|mejores|mayor)\b/.test(q)&&previous?.rankingDirection==='low');
  const rolling=latestRanking||!!(inherited&&previous?.latestRanking&&!previousGames);
  const focus:Focus={matchIds:selected.map(m=>m.id),phase,...(mode?{evidenceMode:mode}:{}),...(metric?{metric}:{}),names:named,story:!!wantsStory,...(progression?{progression:true}:{}),
    ...(performanceRanking||namedPair?{performance:role??'all',rankingDirection:lower?'low':'high'}:{}),...(matchType?{matchType}:{}),
    ...(rolling?{latestRanking:true}:{}),...(unfilteredMatchIds?{unfilteredMatchIds}:{})};
  if (options.scopeOnly) return no('',focus);
  if(mode) {
    selected=selected.map(m=>({...m,[phase]:evidenceCut(m[phase],mode)}));
  }
  if(namedPair&&role&&(!metric||['rating','goals','assists','shots'].includes(metric))&&(!follow||metric||performanceRanking||explicitRole||newTypeSelection||sourceRefinement||previousGames))
    return comparePair(selected,role,phase,focus,metric,mode,data.timezone);
  if (performanceRanking&&(!named.length||!!previous?.performance&&follow)) return rankPerformance(selected,role,phase,focus,lower,rolling,named);
  const source=(m:ChatMatch,c:ChatCut)=>metricSource(m,c,phase,mode);
  if (wantsStory) {
    if(mode)return no('La crónica no sustituye a los datos de la fuente solicitada.',focus);
    const published=(data.stories??[]).filter(s=>Number.isFinite(Date.parse(s.at)));
    const matchIds=new Set(selected.map(m=>m.id));
    const stories=published.filter(s=>(!explicitDay || lastDate(s.at,data.timezone)===explicitDay)&&
      (unscopedStory||((namedFixture||options.selectedId||follow||sessionQuery)&&s.matchIds?.some(id=>matchIds.has(id)))));
    const article=[...stories].sort((a,b)=>Date.parse(b.at)-Date.parse(a.at))[0];
    if (!article) return no('No hay una crónica publicada para ese partido o fecha en el contexto disponible.',focus);
    const topic=q.split(' ').filter(x=>x.length>=4&&!['cronica','dice','dijo','sobre','del','partido','vuelta','final','hizo','cuenta','resultados'].includes(x));
    const paragraphs=article.text.split(/\n+/).filter(Boolean);
    const relevant=paragraphs.map(text=>({text,score:topic.filter(w=>matchPhrase(w,clean(text))).length})).sort((a,b)=>b.score-a.score)[0];
    const sample=(relevant?.score?relevant.text:article.text).slice(0,600);
    return {text:`De «${article.title}»: ${sample}`,sources:[{label:`Crónicas · ${lastDate(article.at,data.timezone)} · ${article.title}`}],focus};
  }
  const subject=q.match(/\b(?:hizo|tuvo|dio|metio|recupero|completo|intento|gano) ([a-z0-9]+)/)?.[1];
  if (!named.length&&metric&&metric!=='score'&&subject&&!['el','la','los','las','mas','menos','cuantos','cuantas','wabi','nuestro','rival'].includes(subject)&&!/quien/.test(q)) {
    return no('No he identificado al jugador. Dime el nombre que figura en su ficha.',focus);
  }
  // Don't substitute a team total for a named-player question that failed to resolve.
  if (!named.length&&/\b(?:de|tuvo|hizo|dio) [a-z]+/.test(q)&&!(/quien|equipo|rival|tercio|partido|descanso|vuelta|ida|noche|club|hicimos/.test(q))
      &&metric&&metric!=='score') return no('No he identificado al jugador en este conjunto de datos. Prueba con su nombre tal como aparece en la ficha.',focus);
  if (progression) {
    const rows=selected.flatMap(m=>{
      const c=m[phase],p=c?.players?.find(x=>x.name===named[0]);
      return c&&p?[{m,c,p,s:p.stats}]:[];
    });
    if(rows.length<2)return no('No hay dos partidos con datos individuales comparables para medir la evolución.',focus);
    const keys=['shots','goals','losses','passAccuracy'] as const;
    const comparison=keys.flatMap(k=>{
      const points=rows.map(({s})=>s[k]);
      if(!points.every(number) || points.every(v=>v===points[0]))return [];
      return [labels[k]+': '+points.map(v=>fmt(v)+(k==='passAccuracy'?' %':'')).join(' → ')+'.'];
    });
    const losses=rows.filter(r=>number(r.s.losses)).sort((a,b)=>b.s.losses!-a.s.losses!);
    const decline=losses.length===rows.length&&losses[0]!.s.losses!==losses.at(-1)!.s.losses?
      'El partido con más pérdidas fue '+losses[0]!.m.name+' ('+fmt(losses[0]!.s.losses!)+'). ':'';
    return {text:named[0]+' · '+rows.length+'/'+selected.length+' partidos con ficha. '+decline+comparison.join(' '),
      sources:uniqueSources(rows.flatMap(({m,c,p})=>playerSources(m,c,p,keys,phase,mode))),focus};
  }
  if (!metric) return no('Prueba a preguntar por el marcador, el xG, la posesión, las intercepciones o un jugador. También puedes pedirme la crónica publicada.',focus);
  if (!selected.length) return no('No encuentro partidos de esa fecha o eliminatoria en este contexto.',focus);
  const usePlayers=named.length>0 || roleMetricRanking || /quien|jugador|defensa con mas|lider/.test(q) || ['assists','rating'].includes(metric);
  const readings=selected.flatMap(m=>{const c=m[phase];return c?[{m,c}]:[];});
  let lines:string[]=[];
  let sources:Answer['sources']=[];
  if (usePlayers&&metric!=='score') {
    const rows = new Map<string,{sum:number;ids:Set<string>;attempts:number;knownAttempts:number;completed:number;knownCompletions:number}>();
    const attemptKey=metric==='passAccuracy'||metric==='passCompletions'?'passes':metric==='tacklesWon'?'tackles':metric==='defensiveDuels'?'defensiveDuelsAttempted':metric==='pressurePasses'?'pressurePassAttempts':undefined;
    const usedSources: {label:string;url?:string}[]=[];
    for (const {m,c} of readings) for(const p of c.players??[]) {
      if(role&&actualRole(p.position)!==role)continue;
      const v=p.stats[metric];
      if ((named.length&&!named.includes(p.name)) || !number(v)) continue;
      const r=rows.get(p.name)??{sum:0,ids:new Set<string>(),attempts:0,knownAttempts:0,completed:0,knownCompletions:0};
      if(r.ids.has(m.id))continue;
      r.ids.add(m.id);
      const attempt=attemptKey&&sameOrigin(c,p,metric,attemptKey)?p.stats[attemptKey]:undefined;
      const completed=sameOrigin(c,p,metric,'passCompletions')?p.stats.passCompletions:undefined;
      if(number(attempt)&&(metric==='passAccuracy'||v<=attempt)){
        r.attempts+=attempt;r.knownAttempts++;
        if(metric==='passAccuracy'&&number(completed)&&completed<=attempt){r.completed+=completed;r.knownCompletions++;}
      }
      r.sum+=v;rows.set(p.name,r);
      const usedKeys:(keyof Stats)[]=[metric];
      if(attemptKey&&number(attempt))usedKeys.push(attemptKey);
      if(metric==='passAccuracy'&&number(completed)&&number(attempt))usedKeys.push('passCompletions');
      usedSources.push(...playerSources(m,c,p,usedKeys,phase,mode));
    }
    // Never mix pooled exact rates with averages of rounded per-match rates.
    const poolAccuracy=metric==='passAccuracy'&&rows.size>0&&[...rows.values()].every(r=>r.knownCompletions===r.ids.size&&r.attempts>0);
    const ranking=[...rows].map(([name,v])=>({...v,name,matches:v.ids.size,value:poolAccuracy?100*v.completed/v.attempts:metric==='rating'||metric==='passAccuracy'?v.sum/v.ids.size:v.sum}));
    const describe=(p:typeof ranking[number])=>{
      const allAttempts=p.knownAttempts===p.matches;
      if(metric==='passAccuracy')return fmt(p.value)+' %'+(poolAccuracy?' ('+p.completed+'/'+p.attempts+')':allAttempts?' ('+p.attempts+' intentos)':'');
      return fmt(p.value)+(attemptKey&&allAttempts?' de '+fmt(p.attempts)+(p.attempts?' ('+fmt(100*p.value/p.attempts)+' %)':''):'');
    };
    if (!ranking.length) return no(`No hay datos individuales de ${labels[metric]} para ese tramo${mode==='video'?' en el vídeo revisado':mode==='archive'?' en el archivo EA':''}. No equivale a cero.`,focus);
    if (ranking.some(v=>v.matches!==ranking[0]!.matches||[...v.ids].some(id=>!ranking[0]!.ids.has(id)))) {
      lines=ranking.map(p=>`${p.name}: ${describe(p)} (${p.matches}/${selected.length} partidos con dato).`);
      lines.push('No hay datos de los mismos partidos para todos; no saco un ganador con esta muestra.');
    } else {
      ranking.sort((a,b)=>(/\b(?:menos|menor|peor)\b/.test(q)?a.value-b.value:b.value-a.value)||a.name.localeCompare(b.name));
      const first=ranking[0]!;
      const best=ranking.filter(v=>v.value===first.value);
      const shorts=/breve|cort[ao]|direct[ao]/.test(clean(options.instruction??''));
      const shown=named.length?ranking:shorts?[...best]:ranking.slice(0,3);
      lines=[`${labels[metric].charAt(0).toUpperCase()+labels[metric].slice(1)} · ${cutLabel(phase).toLowerCase()} (${first.matches}/${selected.length} partidos con dato).`,
        ...shown.map(p=>`${p.name}: ${describe(p)}.`)];
      if (!named.length&&best.length>1) lines.push('Hay un empate en el primer puesto.');
    }
    if (metric==='passAccuracy') lines.push(poolAccuracy?'Acierto conjunto calculado con pases completados e intentados verificados.':'Media por partido, no porcentaje conjunto; faltan recuentos exactos comparables.');
    if (metric==='defensiveDuels') lines.push('Esta comparación es solo de duelos defensivos, no una valoración global de quién defendió mejor.');
    const missing=named.filter(n=>!rows.has(n));
    if(missing.length) lines.push(`Sin dato verificado: ${missing.join(', ')}.`);
    sources=uniqueSources(usedSources);
  } else {
    const used=readings.filter(({c})=>metric==='score'?c.score: number(c.team?.[metric]));
    lines=used.map(({m,c})=>{
      if(metric==='score' && c.score)return `${m.name}: ${c.score.join('–')}.`;
      const a=c.team?.[metric as Measured], b=c.rival?.[metric as Measured];
      return `${m.name}: ${fmt(a!)}${metric==='possession'?' %':''} ${labels[metric]}${number(b)?' frente a '+fmt(b)+(metric==='possession'?' %':'')+' del rival':''}.`;
    });
    if(lines.length&&used.length<selected.length)lines.push(`Cobertura: ${used.length} de ${selected.length} partidos en ese tramo.`);
    if(!lines.length)return no(`No tengo ${labels[metric]} verificado para ese tramo${mode==='video'?' en el vídeo revisado':mode==='archive'?' en el archivo EA':''}. No equivale a cero.`,focus);
    sources=used.map(({m,c})=>source(m,c));
  }
  return {text:lines.join('\n'),sources,focus,...((roleMetricRanking||namedPair)&&sources.length?{direct:true as const}:{})};
}

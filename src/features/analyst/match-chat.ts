import {analystInstructionAllowed,analystQuestionAllowed,ANALYST_SCOPE_REFUSAL} from '../../../supabase/functions/_shared/analyst-scope.ts';
export {ANALYST_SCOPE_REFUSAL};
/** Read-only pilot. Missing video metrics are not inferred from a story. */
export type Metric = 'score'|'xg'|'shots'|'possession'|'interceptions'|'keyPasses'|'goals'|'assists'|'passes'|'tackles'|'rating'|'losses'|'passAccuracy'|'defensiveDuels'|'pressurePasses';
type Measured = Exclude<Metric,'score'>;
type Stats = Partial<Record<Measured|'passCompletions'|'defensiveDuelsAttempted'|'pressurePassAttempts',number>>;
export type ChatPlayer = { name:string; stats:Stats };
export type ChatCut = { score?: readonly [number,number]; team?:Stats; rival?:Stats; players?:readonly ChatPlayer[]; source?:string };
export type ChatMatch = { id:string; name:string; at:string; sessionId?:string; sessionSize?:number; final?:ChatCut; half?:ChatCut };
export type ChatStory = { title:string; at:string; text:string; matchIds?:readonly string[] };
export type ChatDataset = { matches:readonly ChatMatch[]; stories?:readonly ChatStory[]; timezone:string; demo?:boolean };
export type Focus = { matchIds?:readonly string[]; phase?:'final'|'half'; metric?:Metric; names?:readonly string[]; story?:boolean; progression?:boolean };
export type Answer = { text:string; sources:readonly {label:string; url?:string}[]; focus:Focus; outOfScope?:true };
const labels:Record<Metric,string> = {
  score:'marcador',xg:'xG',shots:'tiros',possession:'posesión',interceptions:'intercepciones',keyPasses:'pases clave',
  goals:'goles',assists:'asistencias',passes:'pases intentados',tackles:'entradas intentadas',rating:'valoración de EA',losses:'pérdidas de posesión',passAccuracy:'acierto de pase',defensiveDuels:'duelos defensivos ganados',pressurePasses:'pases completados bajo presión',
};
const clean=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const number=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
const fmt=(n:number)=>n.toLocaleString('es-ES',{maximumFractionDigits:2});
const cutLabel=(p:'half'|'final')=>p==='half'?'Descanso':'Final';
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
  if (/pases? (?:completados|acertados|bajo presion)|(?:completo|acerto) (?:mas )?pases/.test(q))return;
  if (/\bpases?\b/.test(q))return 'passes';
  if (/entradas? (?:ganadas|con exito)|(?:gano|ganaron) (?:mas )?entradas/.test(q))return;
  if (/entradas?/.test(q))return 'tackles';
  if (/nota|valoracion/.test(q))return 'rating';
  if (/\bgoles?\b|marc[oae]|anot/.test(q)&&!/marcador/.test(q))return 'goals';
  if (/result|marcador|como (?:qued|nos fue)|ganamos|perdimos/.test(q))return 'score';
};
export function answerMatchChat(data:ChatDataset, question:string, options:{
  selectedId?:string; previous?:Focus; instruction?:string; now?:Date; scopeOnly?:boolean;
}={}):Answer {
  const q=clean(question), previous=options.previous;
  const no=(text:string,focus:Focus={}):Answer=>({text,sources:[],focus});
  if (!q) return no('Escribe una pregunta sobre el club.');
  const knownNames=data.matches.flatMap(m=>[m.name,...(m.final?.players??[]).map(p=>p.name),...(m.half?.players??[]).map(p=>p.name)]);
  const hasContext=!!(previous?.matchIds?.length||previous?.metric||previous?.names?.length||previous?.story||previous?.progression);
  if(!analystQuestionAllowed(question,knownNames,hasContext)||!analystInstructionAllowed(options.instruction??''))
    return {text:ANALYST_SCOPE_REFUSAL,sources:[],focus:previous??{},outOfScope:true};
  // A bounded static query engine, not a general LLM. Avoid producing results
  // for questions outside supported evidence/metrics.
  const unsupported = /\b(?:ppda|xga|mapas? de calor|x a|xa|duelos(?! defensivos)|paradas|bloqueos|despejes)\b|entradas? (?:ganadas|con exito)|(?:gano|ganaron) (?:mas )?entradas/.test(q);
  const completedPasses = /pases? (?:completados|acertados)|(?:completo|acerto) (?:mas )?pases/.test(q);
  if (!options.scopeOnly && (unsupported || (completedPasses && !/bajo presion/.test(q)))) {
    return no('Todavía no puedo consultar esa métrica de forma fiable aquí. No la voy a deducir de otra cifra.',previous);
  }
  const previousGames=/\b(?:esos|estos|aquellos|los mismos) (?:\w+ )?partidos\b/.test(q);
  const follow=previousGames||/^(?:y\b|entonces\b|tambien\b|lo mismo\b)/.test(q);
  const phase=/descanso|primera parte/.test(q)?'half':/final|partido completo/.test(q)?'final':follow?previous?.phase??'final':'final';
  if (/segunda parte|prorroga/.test(q))return no('Aún no puedo aislar ese tramo. Puedes preguntar por el descanso o el final.',previous);
  const metric=metricOf(q)??(follow?previous?.metric:undefined);
  const wantsStory=/cronica|articulo|se publico/.test(q)||(follow&&previous?.story&&!metric);
  const ordered=[...data.matches].filter(m=>Number.isFinite(Date.parse(m.at))).sort((a,b)=>a.at.localeCompare(b.at));
  const names=[...new Set(ordered.flatMap(m=>[...(m.final?.players??[]),...(m.half?.players??[])].map(p=>p.name)))];
  const aliases:Record<string,string[]>={manoliko91:['manu','manoliko'],hiimselu:['selu'],'mazo negro31':['mazo','mazo negro'],'yung-bio31':['yung','junior']};
  const directNames=names.filter(name=>[name,...(aliases[name.toLowerCase()]??[])].some(n=>matchPhrase(clean(n),q)));
  const named=directNames.length?directNames:follow?previous?.names??[]:[];
  let selected=ordered.filter(m=>matchPhrase(clean(m.name),q));
  const askedRival=clean(question.split(',')[0]??question).match(/\b(?:contra|ante) (.+?)(?: (?:ayer|en (?:la|el)|al descanso|a la vuelta)|$)/)?.[1];
  const directFixture = selected.length > 0;
  if (!selected.length&&askedRival) {
    selected=ordered.filter(m=>matchPhrase(askedRival,clean(m.name)));
    if (!selected.length) return no('No encuentro a ese rival en los partidos disponibles.',previous);
  }
  const suppliedDate=question.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0];
  const explicitDay=suppliedDate??(/\bayer\b/.test(q)?priorDay(options.now??new Date(),data.timezone):undefined);
  const sessionQuery=/\bnoche\b|toda la jornada/.test(q);
  const allGames=/todos los partidos/.test(q);
  const globalQuery=/\bglobal\b/.test(q);
  const all=sessionQuery||allGames||previousGames||globalQuery;
  const leg=/\bida\b/.test(q)?'ida':/\bvuelta\b/.test(q)?'vuelta':undefined;
  const cup=/winter cup/.test(q);
  if(cup)selected=(selected.length?selected:ordered).filter(m=>/winter cup/i.test(m.name));
  const archiveScope=options.selectedId?[options.selectedId]:[];
  const namedFixture=!!(askedRival||directFixture||leg||cup);
  if ((globalQuery||allGames)&&!namedFixture&&!sessionQuery&&!explicitDay&&!options.selectedId&&!(follow&&previous?.matchIds?.length))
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
  const inherited=!namedFixture&&!explicitDay&&follow&&previous?.matchIds?.length;
  if (inherited) selected=ordered.filter(m=>previous!.matchIds!.includes(m.id));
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
  if (!selected.length&&!explicitDay&&!leg&&!cup&&!inherited&&!sessionQuery) {
    const newest=ordered.at(-1);
    selected=newest?[newest]:[];
  }
  if (!wantsStory&&(leg||askedRival)&&selected.length>1&&!all&&!explicitDay) return no('Hay más de un partido con ese tramo de la eliminatoria. Elige el partido o indica el rival.');
  const progression=!metric&&named.length===1&&(/empeor|mejor|progres|evoluc/.test(q)||(follow&&previous?.progression));
  const focus:Focus={matchIds:selected.map(m=>m.id),phase,...(metric?{metric}:{}),names:named,story:!!wantsStory,...(progression?{progression:true}:{})};
  if (options.scopeOnly) return no('',focus);
  const source=(m:ChatMatch,c:ChatCut)=>({label:`${m.name} · ${cutLabel(phase)}`,...(c.source&&/^https:\/\/(?:www\.)?youtube\.com\/watch\?/.test(c.source)?{url:c.source}:{})});
  if (wantsStory) {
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
      return c&&p?[{m,c,s:p.stats}]:[];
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
      sources:rows.map(({m,c})=>source(m,c)),focus};
  }
  if (!metric) return no('Prueba a preguntar por el marcador, el xG, la posesión, las intercepciones o un jugador. También puedes pedirme la crónica publicada.',focus);
  if (!selected.length) return no('No encuentro partidos de esa fecha o eliminatoria en este contexto.',focus);
  const usePlayers=named.length>0 || /quien|jugador|defensa con mas|lider/.test(q) || ['assists','rating'].includes(metric);
  const readings=selected.flatMap(m=>{const c=m[phase];return c?[{m,c}]:[];});
  let lines:string[]=[];
  let sources:Answer['sources']=[];
  if (usePlayers&&metric!=='score') {
    const rows = new Map<string,{sum:number;ids:Set<string>;attempts:number;knownAttempts:number;completed:number;knownCompletions:number}>();
    const attemptKey=metric==='passAccuracy'?'passes':metric==='defensiveDuels'?'defensiveDuelsAttempted':metric==='pressurePasses'?'pressurePassAttempts':undefined;
    const used: {m:ChatMatch;c:ChatCut}[] = [];
    for (const {m,c} of readings) for(const p of c.players??[]) {
      const v=p.stats[metric];
      if ((named.length&&!named.includes(p.name)) || !number(v)) continue;
      const r=rows.get(p.name)??{sum:0,ids:new Set<string>(),attempts:0,knownAttempts:0,completed:0,knownCompletions:0};
      if(r.ids.has(m.id))continue;
      r.ids.add(m.id);
      const attempt=attemptKey?p.stats[attemptKey]:undefined;
      const completed=p.stats.passCompletions;
      if(number(attempt)&&(metric==='passAccuracy'||v<=attempt)){
        r.attempts+=attempt;r.knownAttempts++;
        if(metric==='passAccuracy'&&number(completed)&&completed<=attempt){r.completed+=completed;r.knownCompletions++;}
      }
      r.sum+=v;rows.set(p.name,r);
      if(!used.some(x=>x.m.id===m.id))used.push({m,c});
    }
    // Never mix pooled exact rates with averages of rounded per-match rates.
    const poolAccuracy=metric==='passAccuracy'&&rows.size>0&&[...rows.values()].every(r=>r.knownCompletions===r.ids.size&&r.attempts>0);
    const ranking=[...rows].map(([name,v])=>({...v,name,matches:v.ids.size,value:poolAccuracy?100*v.completed/v.attempts:metric==='rating'||metric==='passAccuracy'?v.sum/v.ids.size:v.sum}));
    const describe=(p:typeof ranking[number])=>{
      const allAttempts=p.knownAttempts===p.matches;
      if(metric==='passAccuracy')return fmt(p.value)+' %'+(poolAccuracy?' ('+p.completed+'/'+p.attempts+')':allAttempts?' ('+p.attempts+' intentos)':'');
      return fmt(p.value)+(attemptKey&&allAttempts?' de '+fmt(p.attempts)+(p.attempts?' ('+fmt(100*p.value/p.attempts)+' %)':''):'');
    };
    if (!ranking.length) return no(`No hay datos individuales de ${labels[metric]} para ese tramo. No equivale a cero.`,focus);
    if (ranking.some(v=>v.matches!==ranking[0]!.matches||[...v.ids].some(id=>!ranking[0]!.ids.has(id)))) {
      lines=ranking.map(p=>`${p.name}: ${describe(p)} (${p.matches}/${selected.length} partidos con dato).`);
      lines.push('No hay datos de los mismos partidos para todos; no saco un ganador con esta muestra.');
    } else {
      ranking.sort((a,b)=>b.value-a.value||a.name.localeCompare(b.name));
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
    sources=used.map(({m,c})=>source(m,c));
  } else {
    const used=readings.filter(({c})=>metric==='score'?c.score: number(c.team?.[metric]));
    lines=used.map(({m,c})=>{
      if(metric==='score' && c.score)return `${m.name}: ${c.score.join('–')}.`;
      const a=c.team?.[metric as Measured], b=c.rival?.[metric as Measured];
      return `${m.name}: ${fmt(a!)}${metric==='possession'?' %':''} ${labels[metric]}${number(b)?' frente a '+fmt(b)+(metric==='possession'?' %':'')+' del rival':''}.`;
    });
    if(lines.length&&used.length<selected.length)lines.push(`Cobertura: ${used.length} de ${selected.length} partidos en ese tramo.`);
    if(!lines.length)return no(`No tengo ${labels[metric]} verificado para ese tramo. No equivale a cero.`,focus);
    sources=used.map(({m,c})=>source(m,c));
  }
  return {text:lines.join('\n'),sources,focus};
}

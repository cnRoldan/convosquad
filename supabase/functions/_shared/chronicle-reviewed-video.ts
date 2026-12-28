// Reviewed video is a supplementary archive, never a replacement for EA scores.
// Unknown metrics and differing observations from several sources are omitted.
type Obj = Record<string,unknown>;
const obj = (x:unknown):Obj => x && typeof x==='object' && !Array.isArray(x) ? x as Obj : {};
const number = (x:unknown,max=9999):number|undefined =>
  typeof x==='number' && Number.isFinite(x) && x>=0 && x<=max ? x : undefined;
const int = (x:unknown):number|undefined => typeof x==='number' && Number.isSafeInteger(x) && x>=0 && x<=9999 ? x:undefined;
const label = (x:unknown):string => typeof x==='string' ? x.replace(/[\p{Cc}\p{Cf}<>]/gu,' ').trim().slice(0,80) : '';
const decimal = (n:number) => n.toFixed(2).replace('.',',');
type Stage = 'half_time'|'full_time';
type Row = {id:string; matchRowId?:string; at:string; stage:Stage; evidence:Obj};

function readRow(r:unknown):Row|null {
  const x=obj(r);
  if (typeof x.id!=='string' || !/^\d{1,30}$/.test(x.id) || typeof x.at!=='string' || !Number.isFinite(Date.parse(x.at))
      || x.catalog_version!==1 || (x.stage!=='half_time' && x.stage!=='full_time')) return null;
  const e=obj(x.evidence);
  const scoreValid=Array.isArray(e.score)&&e.score.length===2&&e.score.every(v=>int(v)!==undefined);
  if ((!scoreValid && !(e.source_kind==='team_ocr'&&x.stage==='half_time'&&e.score===null))
      || !Array.isArray(e.players) || e.players.length>22) return null;
  return {id:x.id,...(typeof x.match_row_id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x.match_row_id)?{matchRowId:x.match_row_id}:{}),at:x.at,stage:x.stage,evidence:e};
}

// Ignore the source position/URL while comparing numeric evidence. Never choose
// a more favorable result when two sources disagree on a particular metric.
function consistent<T>(rows:Row[],get:(r:Row)=>T|undefined):T|undefined {
  const values=rows.map(get).filter(v=>v!==undefined);
  return values.length && values.every(v=>v===values[0]) ? values[0] : undefined;
}

function teamPair(rows:Row[],key:string,max=9999):[number,number]|undefined {
  const get=(r:Row,side:'team'|'opponent')=>number(obj(obj(r.evidence.team)[key])[side],max);
  const a=consistent(rows,r=>get(r,'team')), b=consistent(rows,r=>get(r,'opponent'));
  return a===undefined||b===undefined?undefined:[a,b];
}
function teamText(rows:Row[],phase:Stage,omitXg=false,omitCollective=false):string {
  const xg=teamPair(rows,'xg',100), shots=teamPair(rows,'shots'), target=teamPair(rows,'shots_on_target');
  const possession=teamPair(rows,'possession_pct',100);
  const ints=teamPair(rows,'interceptions'), passes=teamPair(rows,'passes_attempted');
  const items:string[]=[];
  if (xg&&!omitXg) items.push(`${decimal(xg[0])}–${decimal(xg[1])} xG`);
  if (shots&&!omitCollective) items.push(`${shots[0]}–${shots[1]} tiros`);
  if (target&&!omitCollective) items.push(`${target[0]}–${target[1]} tiros a puerta`);
  if (possession&&!omitCollective) items.push(`${possession[0]}% de posesión`);
  if (passes&&!omitCollective) items.push(`${passes[0]}–${passes[1]} pases intentados`);
  if (ints&&!omitCollective) items.push(`${ints[0]}–${ints[1]} intercepciones`);
  if(!omitCollective) for(const key of Object.keys(collectiveLabels) as CollectiveMetric[]){
    if(['shots','shots_on_target','possession_pct','passes_attempted','interceptions'].includes(key))continue;
    const pair=teamPair(rows,key);
    if(pair&&pair.some(n=>n>0))items.push(collectiveLabels[key]+': '+pair.join('–'));
  }
  // A verified squad summary may exist even when the opponent panel was
  // skipped. It supports a one-sided statement, never a comparison or zero.
  if(!omitCollective) {
    const squad=(key:string,max=9999)=>consistent(rows,r=>number(obj(r.evidence.teamPlayerSummary)[key],max));
    const totalShots=squad('tiros'), shotPct=squad('tiros_precision_pct',100);
    const totalPasses=squad('pases'), passPct=squad('pases_precision_pct',100);
    const attempted=squad('entradas'), tacklePct=squad('entradas_exito_pct',100);
    const gains=squad('posesion_ganada'), losses=squad('posesion_perdida');
    if(!shots&&totalShots!==undefined)items.push(totalShots+' tiros propios');
    if(shotPct!==undefined&&totalShots!==undefined&&totalShots>0)items.push(shotPct+'% de precisión de tiro');
    if(!passes&&totalPasses!==undefined)items.push(totalPasses+' pases propios intentados');
    if(passPct!==undefined&&totalPasses!==undefined&&totalPasses>0)items.push(passPct+'% de acierto de pase');
    if(attempted!==undefined&&attempted>0&&tacklePct!==undefined)items.push(tacklePct+'% de éxito en '+attempted+' entradas intentadas');
    if(gains!==undefined)items.push(gains+' recuperaciones propias');
    if(losses!==undefined)items.push(losses+' pérdidas propias');
  }
  if (!items.length) return '';
  // User's Clubes Pro thresholds apply to full matches only, never half-time.
  if (phase==='full_time'&&xg&&!omitXg) {
    if (xg[0]>3) items.push('producción ofensiva reseñable');
    else if (xg[0]<1.5) items.push('producción ofensiva escasa');
    else if (xg[0]>2.5) items.push('producción ofensiva aceptable');
    if (xg[1]>2) items.push('ocasiones concedidas preocupantes');
    const gf=consistent(rows,r=>int((r.evidence.score as unknown[])[0]));
    if (gf!==undefined&&xg[0]>3&&xg[0]-gf>=1) items.push('el marcador no refleja las ocasiones generadas');
  }
  return items.join('; ');
}

function playerHighlights(rows:Row[]):string {
  const names=new Set<string>();
  for (const r of rows) for (const p of r.evidence.players as unknown[]) {
    const name=label(obj(p).player);
    if (name) names.add(name);
  }
  const lines:string[]=[];
  const possession=teamPair(rows,'possession_pct',100), xg=teamPair(rows,'xg',100);
  // Only flag low defensive volume if measured collective context supports it:
  // rival had more of the ball and generated a concerning xGA (club's rubric).
  const underPressure=!!possession&&!!xg&&possession[1]>50&&xg[1]>2;
  for (const name of names) {
    const player=(r:Row)=>{
      const matches=(r.evidence.players as unknown[]).map(obj).filter(p=>label(p.player)===name);
      return matches.length===1 ? matches[0] : {};
    };
    const position=consistent(rows,r=>label(player(r).position)||undefined);
    const stat=(group:'basic'|'advanced',k:string,decimalValue=false)=>consistent(rows,r=>
      (decimalValue?number:int)(obj(player(r)[group])[k]));
    // Do not infer named positions when a source is ambiguous.
    if (!position || !['LI','LD','DCI','DCD','DFC','CB','LB','RB','LWB','RWB','POR','GK','MVI','MVD','MCD','MC','MOI','MOD','MCO','DC','EI','ED'].includes(position)) continue;
    const def=['LI','LD','DCI','DCD','DFC','CB','LB','RB','LWB','RWB'].includes(position);
    const mid=['MVI','MVD','MCD','MC'].includes(position);
    const gained=stat('basic','posesion_ganada'), losses=stat('basic','posesion_perdida');
    const attempts=stat('basic','pases'), completed=stat('advanced','pases_completados');
    const accuracy=stat('basic','pases_precision_pct'), interceptions=stat('advanced','intercepciones');
    const duels=stat('advanced','duelos_defensivos'), won=stat('advanced','duelos_defensivos_ganados');
    const keys=stat('advanced','pases_clave'), xg=stat('advanced','xg_sin_penaltis',true), xa=stat('advanced','xa',true);
    const blocks=stat('advanced','bloqueos'), clearances=stat('advanced','despejes');
    const tackleAttempts=stat('basic','entradas');
    const normalWon=stat('advanced','entradas_normales_ganadas'), aggressiveWon=stat('advanced','entradas_agresivas_ganadas');
    // No rounding of EA's displayed percentage into a made-up exact count.
    // These are exact, distinct successful entry counters from the detail sheet.
    const tacklesWon=normalWon!==undefined&&aggressiveWon!==undefined&&tackleAttempts!==undefined
      && normalWon+aggressiveWon<=tackleAttempts ? normalWon+aggressiveWon:undefined;
    const pa=stat('advanced','pases_bajo_presion'), pc=stat('advanced','pases_completados_bajo_presion');
    const items:string[]=[];
    const goals=stat('basic','goles'), assists=stat('basic','asistencias');
    if(goals!==undefined&&goals>0)items.push(goals+' '+(goals===1?'gol':'goles'));
    if(assists!==undefined&&assists>0)items.push(assists+' '+(assists===1?'asistencia':'asistencias'));
    const count=(n:number|undefined,min:number)=>n!==undefined&&n>=min;
    if ((def||mid)&&count(gained,6)) items.push(`${gained} recuperaciones`);
    else if ((def||mid)&&gained!==undefined&&gained<3&&underPressure)
      items.push(`${gained} recuperaciones, cifra baja en un partido con más balón rival y ocasiones concedidas`);
    // Six is unambiguously notable under Claudio's as-yet unsettled 5/6 boundary.
    if (def&&tacklesWon!==undefined&&tacklesWon>=6) items.push(`${tacklesWon}/${tackleAttempts} entradas ganadas`);
    else if (def&&tacklesWon!==undefined&&tacklesWon<3&&tackleAttempts!==undefined&&tackleAttempts>=3&&underPressure)
      items.push(`${tacklesWon}/${tackleAttempts} entradas ganadas (volumen bajo)`);
    if (def&&count(interceptions,5)) items.push(`${interceptions} intercepciones`);
    if (def&&won!==undefined&&duels!==undefined&&duels>0&&won<=duels&&(won>=3||duels>=4&&won*2<=duels))
      items.push(`${won}/${duels} duelos defensivos${duels>=4&&won*2<=duels?' (eficacia insuficiente)':''}`);
    if (def&&attempts!==undefined&&completed!==undefined&&attempts>0&&completed<=attempts&&(completed<10||completed>20))
      items.push(`${completed}/${attempts} pases completados${completed<10?' (volumen bajo)':''}`);
    else if(def&&attempts!==undefined&&attempts>=10&&accuracy!==undefined&&accuracy<=100&&(accuracy<80||accuracy>=90))
      items.push(`${accuracy}% de acierto con ${attempts} intentos${accuracy<80?' (impreciso)':''}`);
    if (mid&&losses!==undefined&&losses<=1&&attempts!==undefined&&attempts>=10)
      items.push(`${losses} ${losses===1?'pérdida':'pérdidas'} con ${attempts} pases intentados (buen cuidado del balón)`);
    else if ((def||mid)&&losses!==undefined&&losses>=4&&attempts!==undefined)
      items.push(`${losses} pérdidas con ${attempts} pases intentados, ${mid&&losses>=6?'cifra preocupante para organizar el juego':'a revisar según el contexto'}`);
    if (def&&count(blocks,1)) items.push(`${blocks} bloqueos`);
    if (def&&count(clearances,5)) items.push(`${clearances} despejes (recurso frecuente, no necesariamente negativo)`);
    if (def&&pa!==undefined&&pc!==undefined&&pa>=4&&pc<=pa&&(pc/pa>=.75||pc===0))
      items.push(`${pc}/${pa} pases bajo presión`);
    if (keys!==undefined && keys>=(def?1:2)) items.push(`${keys} ${keys===1?"pase clave":"pases clave"}`);
    if (!def&&xg!==undefined&&xg>=1) items.push(`${decimal(xg)} xG sin penaltis`);
    if (!def&&xa!==undefined&&xa>=.5) items.push(`${decimal(xa)} xA`);
    if (items.length) lines.push(`${name}: ${items.slice(0,4).join(', ')}`);
  }
  return lines.join('; ');
}

export function reviewedChronicleParagraphs(input:unknown,usedXg:readonly string[]=[]):string[] {
  if (!Array.isArray(input)||input.length>96) return [];
  const matches=new Map<string,Row[]>();
  for (const raw of input) {
    const row=readRow(raw);
    if (!row) continue;
    const group=matches.get(row.id)??[];
    group.push(row);
    matches.set(row.id,group);
  }
  const paragraphs:string[]=[];
  for (const [id,all] of [...matches].sort((a,b)=>Date.parse(a[1][0].at)-Date.parse(b[1][0].at))) {
    const final=all.filter(r=>r.stage==='full_time'), half=all.filter(r=>r.stage==='half_time');
    const names=final.length?final:half;
    const rival=consistent(names,r=>label(r.evidence.rival)||undefined);
    if (!rival) continue;
    const leg=consistent(names,r=>label(r.evidence.leg)||undefined);
    const prefix=`Ante ${rival}${leg?' ('+leg+')':''}`;
    const f=teamText(final,'full_time',usedXg.includes(id+':full_time'),usedXg.includes(id+':full_time:collective')), h=teamText(half,'half_time',usedXg.includes(id+':half_time'),usedXg.includes(id+':half_time:collective'));
    if (f||h) paragraphs.push(`${prefix}: ${f?'Final: '+f+'. ':''}${h?'Al descanso: '+h+'.':''}`.trim());
    // Scoreboard observations supplement the EA result without inventing tactics.
    if (!usedXg.includes(id+':timeline')){
      const t=timeline(all,rival,'');if(t)paragraphs.push(t.text);
    }
    // Player comparisons against partial half-time data would be misleading.
    if (final.length) {
      const p=playerHighlights(final);
      if (p) paragraphs.push(`${prefix} · rendimiento individual: ${p}.`);
    }
  }
  return paragraphs;
}

// First typed advanced fact for the editorial model. Its input has aliases,
// no club/opponent names, EA ids, video URL, or user identity. The real source
// stays server-side for substitution only after validating the model reference.
export type ReviewedXgFact = {
  sourceKey: string;
  input: {id:string; match:string; phase:Stage; metric:'xg'; team:number; opponent:number};
  text: string;
};
export function reviewedChronicleXgFacts(input:unknown, matchIds:readonly string[]):ReviewedXgFact[] {
  if (!Array.isArray(input)||input.length>96) return [];
  const allowed=new Set(matchIds);
  const groups=new Map<string,Row[]>();
  for (const raw of input) {
    const row=readRow(raw);
    if (!row || !row.matchRowId || !allowed.has(row.matchRowId)) continue;
    groups.set(row.id,[...(groups.get(row.id)??[]),row]);
  }
  const facts:ReviewedXgFact[]=[];
  for(const [index,[id,rows]] of [...groups].sort((a,b)=>Date.parse(a[1][0].at)-Date.parse(b[1][0].at)).entries()){
    if(new Set(rows.map(r=>r.matchRowId)).size!==1)continue;
    const final=rows.filter(r=>r.stage==='full_time'), half=rows.filter(r=>r.stage==='half_time');
    const finalPair=teamPair(final,'xg',100), selected=finalPair?final:half, pair=finalPair??teamPair(half,'xg',100);
    const rival=consistent(selected,r=>label(r.evidence.rival)||undefined);
    const leg=consistent(selected,r=>label(r.evidence.leg)||undefined);
    if(!pair||!rival)continue;
    const phase:Stage=finalPair?'full_time':'half_time';
    const stageLabel=phase==='full_time'?'al final':'al descanso';
    facts.push({sourceKey:id+':'+phase,input:{id:'V'+(facts.length+1),match:'M'+(index+1),phase,metric:'xg',team:pair[0],opponent:pair[1]},
      text:`Ante ${rival}${leg?' ('+leg+')':''}, ${stageLabel}: ${decimal(pair[0])}–${decimal(pair[1])} xG.`});
  }
  return facts.slice(0,12);
}

// The model sees only numeric, fixed-catalog facts scoped to an archived fixture
// and period. Never pass arbitrary OCR text, channel handles or URLs to it.
const collectiveLabels = {
  possession_pct:'posesión (%)', shots:'tiros', shots_on_target:'tiros a puerta',
  shots_in_box:'tiros dentro del área', key_passes:'pases clave',
  passes_completed:'pases completados', passes_attempted:'pases intentados',
  interceptions:'intercepciones', defensive_duels_won:'duelos defensivos ganados',
  aerial_duels_won:'duelos aéreos ganados', blocks:'bloqueos', clearances:'despejes',
  saves:'paradas', through_passes:'pases al hueco', line_breaking_passes:'pases que rompen líneas',
  possession_recovery_seconds:'tiempo de recuperación (s)', fouls:'faltas',
  yellow_cards:'amarillas', red_cards:'rojas',
} as const;
type CollectiveMetric=keyof typeof collectiveLabels;
type CollectiveFact={
  sourceKey:string;
  input:{id:string;match:string;phase:Stage;metric:'collective';metrics:Partial<Record<CollectiveMetric,[number,number]>>};
  text:string;
};
type TimelineFact={
  sourceKey:string;
  input:{id:string;match:string;phase:'full_time';metric:'score_timeline';final:[number,number];half?:[number,number];minutesFor?:number[];minutesAgainst?:number[]};
  text:string;
};
export type ReviewedVideoFact=ReviewedXgFact|CollectiveFact|TimelineFact;
const stableArray=(v:unknown,n?:number,max=130):number[]|undefined =>
  Array.isArray(v)&&(n===undefined||v.length===n)&&v.length<=99&&v.every(x=>typeof x==='number'&&Number.isInteger(x)&&x>=0&&x<=max)?v:undefined;
function sharedArray(rows:Row[],read:(r:Row)=>number[]|undefined):number[]|undefined{
  const values=rows.map(read).filter((v):v is number[]=>v!==undefined);
  return values.length&&values.every(v=>JSON.stringify(v)===JSON.stringify(values[0]))?values[0]:undefined;
}
function timeline(rows:Row[],rival:string,match:string):Omit<TimelineFact,'sourceKey'>|undefined{
  const final=rows.filter(r=>r.stage==='full_time');
  const half=rows.filter(r=>r.stage==='half_time');
  // Goal minutes are only accepted from a reviewed final scoreboard, never
  // from a noisy HUD fragment or from the final score on its own.
  const official=sharedArray(final,r=>stableArray(r.evidence.score,2,99));
  if(!official)return;
  const h=sharedArray(half,r=>stableArray(r.evidence.score,2,99));
  const minutes=(side:string,expected:number)=>sharedArray(final,r=>{
    const v=obj(r.evidence.videoTimeline);
    if(v.kind!=='final_scoreboard'||!Number.isInteger(v.sourceSecond)||Number(v.sourceSecond)<0||Number(v.sourceSecond)>21600)return;
    const value=stableArray(v[side],expected);
    return value?.every(n=>n>0)?value:undefined;
  });
  const a=minutes('minutesFor',official[0]),b=minutes('minutesAgainst',official[1]);
  // Timing-only evidence is optional. Do not invent a half for matches where
  // the stream began late, or infer individual scorer names from player cards.
  const safeHalf=h&&h[0]<=official[0]&&h[1]<=official[1]?h as [number,number]:undefined;
  if(!safeHalf&&!a&&!b)return;
  const input:TimelineFact['input']={id:'',match,phase:'full_time',metric:'score_timeline',final:official as [number,number],
    ...(safeHalf?{half:safeHalf}:{}),...(a?{minutesFor:a}:{}),...(b?{minutesAgainst:b}:{})};
  const items=[safeHalf?'descanso '+safeHalf.join('–'):'', 'final '+official.join('–'),
    a?.length?'tantos de Wabi en '+a.map(n=>n+'′').join(', '):'',b?.length?'tantos del rival en '+b.map(n=>n+'′').join(', '):''].filter(Boolean);
  return {input,text:'Ante '+rival+': '+items.join('; ')+'.'};
}
export function reviewedChronicleFacts(input:unknown, matchIds:readonly string[]):ReviewedVideoFact[]{
  if(!Array.isArray(input)||input.length>96)return [];
  const facts:ReviewedVideoFact[]=reviewedChronicleXgFacts(input,matchIds);
  const allow=new Set(matchIds), groups=new Map<string,Row[]>();
  for(const raw of input){const r=readRow(raw);if(r?.matchRowId&&allow.has(r.matchRowId))groups.set(r.id,[...(groups.get(r.id)??[]),r]);}
  for(const [index,[id,rows]] of [...groups].sort((a,b)=>Date.parse(a[1][0].at)-Date.parse(b[1][0].at)).entries()){
    if(new Set(rows.map(r=>r.matchRowId)).size!==1)continue;
    const match='M'+(index+1), rival=consistent(rows,r=>label(r.evidence.rival)||undefined);
    if(!rival)continue;
    const t=timeline(rows,rival,match);
    if(t){t.input.id='V'+(facts.length+1);facts.push({sourceKey:id+':timeline',...t});}
    for(const phase of ['full_time','half_time'] as const){
      const cuts=rows.filter(r=>r.stage===phase);
      const full=rows.filter(r=>r.stage==='full_time');
      const metrics:CollectiveFact['input']['metrics']={};
      for(const field of Object.keys(collectiveLabels) as CollectiveMetric[]){
        // Use the final for each metric where it exists; the half is fallback,
        // never added to the final as if it represented another match.
        if(phase==='half_time'&&teamPair(full,field,field==='possession_pct'?100:9999))continue;
        const pair=teamPair(cuts,field,field==='possession_pct'?100:9999);
        if(!pair||(field==='possession_pct'&&pair[0]+pair[1]!==100)||
          (field!=='possession_recovery_seconds'&&pair.some(n=>!Number.isInteger(n))))continue;
        metrics[field]=pair;
      }
      if(!Object.keys(metrics).length)continue;
      const desc=Object.entries(metrics).map(([field,pair])=>collectiveLabels[field as CollectiveMetric]+': '+pair.join('–')).join('; ');
      facts.push({sourceKey:id+':'+phase+':collective',input:{id:'V'+(facts.length+1),match,phase,metric:'collective',metrics},
        text:'Ante '+rival+', '+(phase==='full_time'?'al final':'al descanso')+': '+desc+'.'});
    }
  }
  return facts.slice(0,24);
}

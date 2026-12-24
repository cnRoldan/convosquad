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
type Row = {id:string; at:string; stage:Stage; evidence:Obj};

function readRow(r:unknown):Row|null {
  const x=obj(r);
  if (typeof x.id!=='string' || !/^\d{1,30}$/.test(x.id) || typeof x.at!=='string' || !Number.isFinite(Date.parse(x.at))
      || x.catalog_version!==1 || (x.stage!=='half_time' && x.stage!=='full_time')) return null;
  const e=obj(x.evidence);
  if (!Array.isArray(e.score) || e.score.length!==2 || e.score.some(v=>int(v)===undefined)
      || !Array.isArray(e.players) || e.players.length>22) return null;
  return {id:x.id,at:x.at,stage:x.stage,evidence:e};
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
function teamText(rows:Row[],phase:Stage):string {
  const xg=teamPair(rows,'xg',100), shots=teamPair(rows,'shots'), target=teamPair(rows,'shots_on_target');
  const possession=teamPair(rows,'possession_pct',100);
  const ints=teamPair(rows,'interceptions'), passes=teamPair(rows,'passes_attempted');
  const items:string[]=[];
  if (xg) items.push(`${decimal(xg[0])}–${decimal(xg[1])} xG`);
  if (shots) items.push(`${shots[0]}–${shots[1]} tiros`);
  if (target) items.push(`${target[0]}–${target[1]} tiros a puerta`);
  if (possession) items.push(`${possession[0]}% de posesión`);
  if (passes) items.push(`${passes[0]}–${passes[1]} pases intentados`);
  if (ints) items.push(`${ints[0]}–${ints[1]} intercepciones`);
  if (!items.length) return '';
  // User's Clubes Pro thresholds apply to full matches only, never half-time.
  if (phase==='full_time'&&xg) {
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

export function reviewedChronicleParagraphs(input:unknown):string[] {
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
  for (const [,all] of [...matches].sort((a,b)=>Date.parse(a[1][0].at)-Date.parse(b[1][0].at))) {
    const final=all.filter(r=>r.stage==='full_time'), half=all.filter(r=>r.stage==='half_time');
    const names=final.length?final:half;
    const rival=consistent(names,r=>label(r.evidence.rival)||undefined);
    if (!rival) continue;
    const leg=consistent(names,r=>label(r.evidence.leg)||undefined);
    const prefix=`Ante ${rival}${leg?' ('+leg+')':''}`;
    const f=teamText(final,'full_time'), h=teamText(half,'half_time');
    if (f||h) paragraphs.push(`${prefix}: ${f?'Final: '+f+'. ':''}${h?'Al descanso: '+h+'.':''}`.trim());
    // Player comparisons against partial half-time data would be misleading.
    if (final.length) {
      const p=playerHighlights(final);
      if (p) paragraphs.push(`${prefix} · rendimiento individual: ${p}.`);
    }
  }
  return paragraphs;
}

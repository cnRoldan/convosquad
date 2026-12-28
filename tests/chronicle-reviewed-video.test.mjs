import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reviewedChronicleParagraphs} from '../supabase/functions/_shared/chronicle-reviewed-video.ts';
import {appendChronicleProgress} from '../supabase/functions/_shared/chronicle-ai.ts';

const row=(id,stage,team,players=[])=>({id,at:'2026-12-20T23:17:31Z',stage,catalog_version:1,evidence:{
  rival:'Un rival ficticio',leg:'vuelta',score:stage==='full_time'?[2,0]:[0,0],team,players}});
const metric=(team,opponent)=>({team,opponent,panel:'summary',second:10});
test('final and halftime remain distinct; final thresholds only',()=>{
  const text=reviewedChronicleParagraphs([
    row('1','half_time',{xg:metric(1.19,0),shots:metric(4,0)}),
    row('1','full_time',{xg:metric(3.94,.68),shots:metric(10,2),possession_pct:metric(61,39)}),
  ]).join('\n');
  assert.match(text,/Final: 3,94–0,68 xG/);
  assert.match(text,/Al descanso: 1,19–0,00 xG/);
  assert.match(text,/producción ofensiva reseñable/);
  assert.doesNotMatch(text,/escasa/);
  assert.doesNotMatch(text,/5,13/);
});
test('missing is not zero; unsupported catalog, duplicates with conflict and half-only player remarks omitted',()=>{
  const p={player:'Jugador ficticio',position:'DCI',basic:{posesion_ganada:6},advanced:{intercepciones:5}};
  const a=row('1','half_time',{xg:metric(.9,0)},[p]);
  const b=row('1','half_time',{xg:metric(.8,0),shots:metric(3,0)},[p]);
  const text=reviewedChronicleParagraphs([a,b,{...row('2','full_time',{xg:metric(9,0)}),catalog_version:2}]).join('\n');
  assert.match(text,/Al descanso: 3–0 tiros/);
  assert.doesNotMatch(text,/xG|Jugador ficticio|Final:/);
});
test('position-specific defense, efficacy, pressure and creation are highlighted with precise evidence',()=>{
  const text=reviewedChronicleParagraphs([row('1','full_time',{},[
    {player:'Central ficticio',position:'DCI',basic:{posesion_ganada:6,pases:15,posesion_perdida:2},advanced:{intercepciones:5,duelos_defensivos:5,duelos_defensivos_ganados:3,pases_completados_bajo_presion:5,pases_bajo_presion:7}},
    {player:'Lateral ficticio',position:'LD',basic:{pases:12,posesion_perdida:4},advanced:{duelos_defensivos:4,duelos_defensivos_ganados:2,pases_clave:1}},
  ])]).join('\n');
  assert.match(text,/Central ficticio: 6 recuperaciones, 5 intercepciones, 3\/5 duelos defensivos/);
  assert.match(text,/Lateral ficticio: 2\/4 duelos defensivos \(eficacia insuficiente\), 4 pérdidas con 12 pases intentados/);
  assert.match(text,/1 pase clave/);
});
test('saving budget preserves team conclusion and never truncates a video paragraph',()=>{
  const session={callId:'1',startsAt:'2026-12-20T22:00:00Z',endsAt:'2026-12-21T00:00:00Z',status:'closed',premium:true,revision:'a',current:[],previous:[]};
  const draft={headline:'Una noche',observations:[{text:'Texto validado.',evidenceIds:[]}]};
  const result=appendChronicleProgress(draft,session,null,'',['Un dato de vídeo', 'a'.repeat(3400)]);
  assert.equal(result.observations[0].text,'Texto validado.');
  assert.equal(result.observations[1].text,'Un dato de vídeo');
  assert.match(result.observations.at(-1).text,/Conclusión/);
  assert.ok(result.observations.every(x=>x.text.length<3400));
});
test('editorial wording is neutral and the rubric gives measured context for losses, recoveries and entries',()=>{
  const defenders=[
    {player:'Central exacto',position:'DCI',basic:{posesion_ganada:2,entradas:9},advanced:{entradas_normales_ganadas:4,entradas_agresivas_ganadas:2}},
    {player:'Lateral incompleto',position:'LD',basic:{posesion_ganada:1,entradas:8,entradas_exito_pct:75}},
    {player:'Organizador',position:'MCD',basic:{posesion_perdida:1,pases:22}},
    {player:'Pivote',position:'MC',basic:{posesion_perdida:5,pases:20}},
    {player:'Pivote en alerta',position:'MC',basic:{posesion_perdida:6,pases:20}},
  ];
  const defended=reviewedChronicleParagraphs([row('1','full_time',{xg:metric(1,2.4),possession_pct:metric(40,60)},defenders)]).join('\n');
  assert.match(defended,/Ante Un rival ficticio/);
  assert.doesNotMatch(defended,/vídeo|consultando|IA/i);
  assert.match(defended,/Central exacto: 2 recuperaciones, cifra baja/);
  assert.match(defended,/6\/9 entradas ganadas/);
  assert.doesNotMatch(defended,/6\/8 entradas ganadas/);
  assert.match(defended,/Organizador: 1 pérdida con 22 pases intentados \(buen cuidado del balón\)/);
  assert.match(defended,/Pivote: 5 pérdidas con 20 pases intentados, a revisar/);
  assert.match(defended,/Pivote en alerta: 6 pérdidas con 20 pases intentados, cifra preocupante/);
  const controlled=reviewedChronicleParagraphs([row('2','full_time',{xg:metric(3.2,.2),possession_pct:metric(70,30)},defenders)]).join('\n');
  assert.doesNotMatch(controlled,/cifra baja|Lateral incompleto/);
  assert.match(controlled,/6\/9 entradas ganadas/);
});

test('the squad-only summary is kept without inventing opponent data',()=>{
  const fixture=row('55','full_time',{},[{player:'Delantero ficticio',position:'DC',basic:{goles:2,asistencias:1}}]);
  fixture.evidence.teamPlayerSummary={tiros:9,tiros_precision_pct:78,pases:146,pases_precision_pct:77,entradas:42,entradas_exito_pct:36,posesion_ganada:45,posesion_perdida:48};
  const text=reviewedChronicleParagraphs([fixture]).join('\n');
  assert.match(text,/9 tiros propios/);
  assert.match(text,/146 pases propios intentados/);
  assert.match(text,/45 recuperaciones propias/);
  assert.match(text,/48 pérdidas propias/);
  assert.match(text,/Delantero ficticio: 2 goles, 1 asistencia/);
  assert.doesNotMatch(text,/9–0 tiros/);
});
